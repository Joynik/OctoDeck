use super::{Bunx, Item, Npm, access, npx, read, valid};
use std::{
    fs,
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
    process::Command,
};

pub(super) fn directory() -> Result<PathBuf, String> {
    let output = Command::new("/usr/bin/id")
        .arg("-u")
        .output()
        .map_err(|e| e.to_string())?;
    let uid = String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse::<u32>()
        .map_err(|e| e.to_string())?;
    let base = PathBuf::from(read("bun", &["pm", "cache"])?.trim());
    if !base.is_absolute() || !output.status.success() {
        return Err("invalid".into());
    }
    let name = format!(".bunx-{uid}");
    let primary = base.join(&name);
    for path in [&primary, &std::env::temp_dir().join(&name)] {
        match path.symlink_metadata() {
            Ok(meta) if meta.is_dir() && meta.uid() == uid && meta.mode() & 0o077 == 0 => {
                return Ok(path.clone());
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            _ => return Err("diskDenied".into()),
        }
    }
    Ok(primary)
}

fn entry(root: &Path, dir: &Path) -> Option<Item> {
    let id = dir.strip_prefix(root).ok()?.to_str()?;
    let (name, request) = id.rsplit_once('@')?;
    if !valid(Npm, name) || request.is_empty() || request.contains("+registry=") {
        return None;
    }
    let manifest = npx::manifest(&dir.join("package.json"))?;
    let spec = manifest["dependencies"][name].as_str()?;
    if !(npx::version(spec.trim_start_matches(['^', '~'])) || spec == "latest") {
        return None;
    }
    // Bun's isolated linker points through node_modules/.bun within this entry.
    let package = dir.join("node_modules").join(name).canonicalize().ok()?;
    if !package.starts_with(dir.join("node_modules")) {
        return None;
    }
    let data = npx::manifest(&package.join("package.json"))?;
    let current = data["version"].as_str()?;
    if data["name"] != name || !npx::version(current) {
        return None;
    }
    let tag = request.split('+').next()?;
    Some(Item {
        id: id.into(),
        name: name.into(),
        current: current.into(),
        detail: id.into(),
        path: dir.display().to_string(),
        pinned: npx::version(tag),
        ..Item::default()
    })
}

fn directories(root: &Path) -> Result<Vec<PathBuf>, String> {
    Ok(fs::read_dir(root)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.path())
        .collect())
}

fn scan(root: &Path) -> Result<Vec<Item>, String> {
    let root = match root.canonicalize() {
        Ok(root) => root,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e.to_string()),
    };
    let mut items = Vec::new();
    for dir in directories(&root)? {
        if dir
            .file_name()
            .is_some_and(|s| s.as_encoded_bytes().starts_with(b"@"))
        {
            items.extend(directories(&dir)?.iter().filter_map(|p| entry(&root, p)));
        } else if let Some(item) = entry(&root, &dir) {
            items.push(item);
        }
    }
    Ok(items)
}

pub(super) fn list() -> Result<Vec<Item>, String> {
    scan(&access::directory(Bunx)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    #[test]
    fn isolated_and_scoped_packages_are_read_only() -> std::io::Result<()> {
        let root = std::env::temp_dir().join(format!("atlas-bunx-{}", std::process::id()));
        fs::create_dir(&root)?;
        let dir = root.join("@org/cli@1.2.3");
        let modules = dir.join("node_modules");
        let real = modules.join(".bun/cli/node_modules/@org/cli");
        fs::create_dir_all(&real)?;
        fs::create_dir(modules.join("@org"))?;
        symlink(&real, modules.join("@org/cli"))?;
        fs::write(
            dir.join("package.json"),
            r#"{"dependencies":{"@org/cli":"1.2.3"}}"#,
        )?;
        fs::write(
            real.join("package.json"),
            r#"{"name":"@org/cli","version":"1.2.3"}"#,
        )?;
        let rows = scan(&root).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].name, "@org/cli");
        assert!(rows[0].pinned && !rows[0].managed && !rows[0].upgradable);
        fs::remove_file(modules.join("@org/cli"))?;
        symlink(&root, modules.join("@org/cli"))?;
        fs::write(
            root.join("package.json"),
            r#"{"name":"@org/cli","version":"1.2.3"}"#,
        )?;
        assert!(scan(&root).unwrap().is_empty());
        fs::remove_dir_all(root)
    }

    #[test]
    fn latest_cache_ignores_locks_and_invalid_entries() -> std::io::Result<()> {
        let root = std::env::temp_dir().join(format!("atlas-bunx-latest-{}", std::process::id()));
        fs::create_dir(&root)?;
        let dir = root.join("shadcn@latest");
        let pkg = dir.join("node_modules/shadcn");
        fs::create_dir_all(&pkg)?;
        fs::write(root.join("shadcn@latest.lock"), "")?;
        fs::write(
            dir.join("package.json"),
            r#"{"dependencies":{"shadcn":"^4.24.1"}}"#,
        )?;
        fs::write(
            pkg.join("package.json"),
            r#"{"name":"shadcn","version":"4.24.1"}"#,
        )?;
        let rows = scan(&root).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].current, "4.24.1");
        assert!(!rows[0].pinned);
        fs::write(
            pkg.join("package.json"),
            r#"{"name":"wrong","version":"4.24.1"}"#,
        )?;
        assert!(scan(&root).unwrap().is_empty());
        for op in ["install", "upgrade", "remove", "pin", "unpin"] {
            assert!(super::super::plan(Bunx, op, "shadcn").is_err());
        }
        fs::remove_dir_all(root)
    }
}
