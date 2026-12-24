use super::{Go, Item, access, npx, part, program, read};
use serde_json::Value;
use std::{
    fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::Command,
};

pub(super) fn directory() -> Result<PathBuf, String> {
    let raw = read("go", &["env", "-json", "GOBIN", "GOPATH"])?;
    let env: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    if let Some(bin) = env["GOBIN"].as_str().filter(|v| !v.is_empty()) {
        return Ok(bin.into());
    }
    let paths = env["GOPATH"].as_str().ok_or("invalid")?;
    let root = std::env::split_paths(paths).next().ok_or("invalid")?;
    Ok(root.join("bin"))
}

fn valid(path: &str) -> bool {
    path.len() <= 256
        && path
            .split('/')
            .all(|s| part(s) && !s.contains("..") && !s.ends_with('.'))
        && path
            .split('/')
            .next()
            .is_some_and(|host| host.contains('.') && !host.contains('_'))
}

fn executable(id: &str) -> Option<&str> {
    if !valid(id) || !id.contains('/') {
        return None;
    }
    let mut parts = id.rsplit('/');
    let last = parts.next()?;
    if let Some(v) = last.strip_prefix('v')
        && !v.starts_with('0')
        && v != "1"
        && !v.is_empty()
        && v.bytes().all(|c| c.is_ascii_digit())
    {
        return parts.next();
    }
    Some(last)
}

fn parse(path: &Path, info: &str) -> Option<Item> {
    let id = info
        .lines()
        .find_map(|line| line.strip_prefix("\tpath\t"))?;
    let name = executable(id)?;
    if path.file_name()? != name {
        return None;
    }
    let mut lines = info.lines();
    let mut fields = lines
        .find_map(|line| line.strip_prefix("\tmod\t"))?
        .split_whitespace();
    let module = fields.next()?;
    let current = fields.next()?;
    if !valid(module) || !(id == module || id.strip_prefix(module)?.starts_with('/')) {
        return None;
    }
    let managed = current.strip_prefix('v').is_some_and(npx::version)
        && !lines
            .next()
            .is_some_and(|line| line.trim_start().starts_with("=>"));
    Some(Item {
        id: id.into(),
        name: name.into(),
        detail: id.into(),
        origin: module.into(),
        current: current.into(),
        path: path.to_str()?.into(),
        managed,
        upgradable: managed,
        ..Item::default()
    })
}

fn inspect(path: &Path) -> Option<Item> {
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() || meta.permissions().mode() & 0o111 == 0 {
        return None;
    }
    let output = read("go", &["version", "-m", path.to_str()?]).ok()?;
    parse(path, &output)
}

pub(super) fn list() -> Result<Vec<Item>, String> {
    let dir = access::directory(Go)?;
    match fs::read_dir(dir) {
        Ok(entries) => Ok(entries
            .flatten()
            .filter_map(|entry| inspect(&entry.path()))
            .collect()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(e) => Err(e.to_string()),
    }
}

pub(super) fn check(item: &Item) -> Result<String, String> {
    let query = format!("{}@{}", item.origin, item.current);
    let output = read("go", &["list", "-m", "-u", "-json", &query])?;
    update(item, &output)
}

fn update(item: &Item, output: &str) -> Result<String, String> {
    let data: Value = serde_json::from_str(output).map_err(|e| e.to_string())?;
    if data["Path"] != item.origin || data["Version"] != item.current || !data["Error"].is_null() {
        return Err("invalid".into());
    }
    Ok(data["Update"]["Version"]
        .as_str()
        .unwrap_or_default()
        .into())
}

pub(super) fn catalog(id: &str) -> Result<Vec<Item>, String> {
    let name = executable(id).ok_or("invalid")?;
    Ok(vec![Item {
        id: id.into(),
        name: name.into(),
        detail: id.into(),
        managed: true,
        ..Item::default()
    }])
}

pub(super) fn action(
    op: &str,
    id: &str,
    expected: Option<&[String; 2]>,
) -> Result<(String, Command), String> {
    let path = access::directory(Go)?.join(executable(id).ok_or("invalid")?);
    match op {
        "install" if !path.try_exists().map_err(|e| e.to_string())? && !path.is_symlink() => {}
        "upgrade" | "remove" => {
            let mut item = inspect(&path)
                .filter(|p| p.id == id && p.managed)
                .ok_or("stale")?;
            if let Some(pair) = expected {
                if !pair[1].is_empty() {
                    item.latest = check(&item)?;
                }
                super::verify_upgrade(&[item], id, expected)?;
            }
        }
        _ => return Err("stale".into()),
    }
    if op == "remove" {
        let mut cmd = Command::new("/usr/bin/trash");
        cmd.arg(&path);
        return Ok((format!("/usr/bin/trash {:?}", path), cmd));
    }
    let mut cmd = program("go")?;
    cmd.args(["install", &format!("{id}@latest")]);
    Ok((format!("go install {id}@latest"), cmd))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_matching_commands_and_versioned_modules() {
        let path = Path::new("/tools/demo");
        let info = "demo: go1.25\n\tpath\texample.org/tools/cmd/demo\n\tmod\texample.org/tools\tv1.2.3\th1:x\n";
        let item = parse(path, info).unwrap();
        assert_eq!(item.id, "example.org/tools/cmd/demo");
        assert_eq!(item.origin, "example.org/tools");
        assert!(item.managed);
        assert_eq!(
            update(
                &item,
                r#"{"Path":"example.org/tools","Version":"v1.2.3","Update":{"Version":"v1.3.0"}}"#
            )
            .unwrap(),
            "v1.3.0"
        );
        assert!(update(&item, r#"{"Path":"other.org/tools","Version":"v1.2.3"}"#).is_err());
        assert!(
            !parse(path, &info.replace("v1.2.3", "(devel)"))
                .unwrap()
                .managed
        );
        assert!(
            !parse(path, &format!("{info}\t=>\t../local"))
                .unwrap()
                .managed
        );
        assert!(parse(Path::new("/tools/other"), info).is_none());
        assert!(
            parse(
                path,
                &info.replace("mod\texample.org/tools", "mod\texample.org/tool")
            )
            .is_none()
        );
    }

    #[test]
    fn validates_install_paths_and_go_major_suffix() {
        assert_eq!(executable("github.com/acme/tool/v2"), Some("tool"));
        assert_eq!(executable("golang.org/x/tools/gopls"), Some("gopls"));
        for bad in [
            "-x",
            "example.org/../tool",
            "example.org/a@v1",
            "example.org/...",
            "/usr/bin",
            "example.org/a b",
        ] {
            assert!(catalog(bad).is_err());
        }
    }
}
