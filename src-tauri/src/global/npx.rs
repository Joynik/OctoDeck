use super::{Item, Npm, journal, program, read, valid};
use serde_json::Value;
use std::{fs, path::Path};

pub(super) fn version(s: &str) -> bool {
    let core = s.split(['-', '+']).next().unwrap_or_default();
    s.len() < 100
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-+".contains(&b))
        && core.split('.').count() == 3
        && core.split('.').all(|n| n.parse::<u64>().is_ok())
}
fn key(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

pub(super) fn manifest(path: &Path) -> Option<Value> {
    if path.is_symlink() {
        return None;
    }
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

fn entry(dir: &Path) -> Option<Item> {
    let id = dir.file_name()?.to_str()?;
    if !key(id) || dir.is_symlink() {
        return None;
    }
    let data = manifest(&dir.join("package.json"))?;
    let specs = data["_npx"]["packages"].as_array()?;
    let [spec] = specs.as_slice() else {
        return None;
    };
    let spec = spec.as_str()?;
    let (name, tag) = spec
        .rsplit_once('@')
        .filter(|(base, _)| !base.is_empty())
        .unwrap_or((spec, ""));
    if !valid(Npm, name) || !data["dependencies"][name].is_string() {
        return None;
    }
    let pkg = manifest(&dir.join("node_modules").join(name).join("package.json"))?;
    if pkg["name"] != name {
        return None;
    }
    let current = pkg["version"].as_str()?;
    let pinned = version(tag);
    let managed =
        version(current) && (tag.is_empty() || tag == "latest" || pinned && tag == current);
    Some(Item {
        id: id.into(),
        name: name.into(),
        current: current.into(),
        detail: spec.into(),
        path: dir.display().to_string(),
        managed,
        pinned,
        upgradable: managed && !pinned,
        ..Item::default()
    })
}
pub(super) fn list() -> Result<Vec<Item>, String> {
    let root = super::access::directory(super::Npx)?;
    if !root.is_absolute() || root.is_symlink() {
        return Err("invalid".into());
    }
    match fs::read_dir(root) {
        Ok(entries) => Ok(entries.flatten().filter_map(|e| entry(&e.path())).collect()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(e) => Err(e.to_string()),
    }
}
fn latest(name: &str) -> Result<String, String> {
    let value = read(
        "npm",
        &[
            "view",
            &format!("{name}@latest"),
            "version",
            "--json",
            "--fetch-retries=0",
            "--fetch-timeout=8000",
        ],
    )?;
    parse_latest(&value)
}
fn parse_latest(text: &str) -> Result<String, String> {
    let response: Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    let value = match response.as_array().map(Vec::as_slice) {
        Some([v]) => v,
        _ => &response,
    };
    value
        .as_str()
        .filter(|s| version(s))
        .map(str::to_owned)
        .ok_or_else(|| "invalid version".into())
}
pub(super) fn numbers(v: &str) -> Option<[u64; 3]> {
    let mut parts = v.split(['.', '-', '+']);
    Some([
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
        parts.next()?.parse().ok()?,
    ])
}
pub(super) fn check(items: &mut [Item], manager: super::Manager) -> Result<(), String> {
    let mut failures = Vec::new();
    let mut available = items
        .iter_mut()
        .filter(|p| p.upgradable || (manager == super::Bunx && !p.pinned))
        .collect::<Vec<_>>();
    for chunk in available.chunks_mut(4) {
        let results = std::thread::scope(|scope| {
            let jobs = chunk
                .iter()
                .map(|p| scope.spawn(|| latest(&p.name)))
                .collect::<Vec<_>>();
            jobs.into_iter()
                .map(|job| job.join().unwrap_or_else(|_| Err("npm".into())))
                .collect::<Vec<_>>()
        });
        for (p, result) in chunk.iter_mut().zip(results) {
            match result {
                Ok(v)
                    if numbers(&v) > numbers(&p.current)
                        || numbers(&v) == numbers(&p.current)
                            && p.current.contains('-')
                            && !v.contains('-') =>
                {
                    p.latest = v;
                }
                Ok(_) => {}
                Err(_) => failures.push(p.name.clone()),
            }
        }
    }
    if failures.is_empty() {
        Ok(())
    } else {
        Err(format!("npm view: {}", failures.join(", ")))
    }
}

fn steps(op: &str, p: &Item) -> Result<(String, Vec<String>), String> {
    if !valid(Npm, &p.name) || !p.managed || !key(&p.id) || !version(&p.current) {
        return Err("invalid".into());
    }
    let target = match op {
        "pin" if !p.pinned => format!("{}@{}", p.name, p.current),
        "unpin" if p.pinned => format!("{}@latest", p.name),
        "upgrade" if p.upgradable => p.detail.clone(),
        "remove" => String::new(),
        _ => return Err("invalid".into()),
    };
    let mut commands = vec![];
    if !target.is_empty() {
        commands.push(format!(
            "npm exec --yes --ignore-scripts --script-shell=/bin/sh --package={target} --call=:"
        ));
    }
    if op != "upgrade" {
        commands.push(format!("npm cache npx rm {}", p.id))
    }
    Ok((target, commands))
}
fn execute(line: &str) -> Result<String, String> {
    let mut cmd = program("npm")?;
    cmd.args(line.split_ascii_whitespace().skip(1));
    let out = journal::tracked(&mut cmd, line.into()).map_err(|e| e.to_string())?;
    let message = format!(
        "{}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    if out.status.success() {
        Ok(message)
    } else {
        Err(format!("{} {message}", out.status))
    }
}

fn display(source: Option<&Item>, commands: &[String]) -> String {
    let header = source
        .map(|p| format!("{} · {}\n{}\n", p.detail, p.current, p.path))
        .unwrap_or_default();
    format!("{header}{}", commands.join("\n"))
}
pub(super) fn preview_upgrade(p: &Item) -> Result<String, String> {
    Ok(display(Some(p), &steps("upgrade", p)?.1))
}
pub(super) fn action(op: &str, id: &str, confirmed: Option<&str>) -> Result<String, String> {
    let (target, commands, source) = if op == "install" && valid(Npm, id) {
        let spec = format!("{id}@latest");
        (
            spec.clone(),
            vec![format!(
                "npm exec --yes --ignore-scripts --script-shell=/bin/sh --package={spec} --call=:"
            )],
            None,
        )
    } else {
        let p = list()?.into_iter().find(|p| p.id == id).ok_or("stale")?;
        let (spec, commands) = steps(op, &p)?;
        (spec, commands, Some(p))
    };
    let display = display(source.as_ref(), &commands);
    let Some(expected) = confirmed else {
        return Ok(display);
    };
    if expected != display || journal::active() {
        return Err("stale".into());
    }
    let mut output = String::new();
    if !target.is_empty() {
        output.push_str(&execute(&commands[0])?);
        if !list()?
            .iter()
            .any(|p| p.detail == target && p.managed && (op != "pin" || p.pinned))
        {
            return Err("stale".into());
        }
    }
    if let Some(old) = source
        && op != "upgrade"
    {
        let current = list()?;
        if !current.iter().any(|p| {
            p.id == old.id
                && p.detail == old.detail
                && p.current == old.current
                && p.path == old.path
                && p.managed
        }) || (!target.is_empty()
            && !current
                .iter()
                .any(|p| p.id != old.id && p.detail == target && p.managed))
        {
            return Err("stale".into());
        }
        output.push_str(&execute(commands.last().ok_or("invalid")?)?);
        if list()?.iter().any(|p| p.id == id) {
            return Err("stale".into());
        }
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn npm_view_accepts_scalar_and_singleton_version() {
        for text in [r#""0.10.46""#, r#"["0.10.46"]"#] {
            assert_eq!(parse_latest(text).unwrap(), "0.10.46");
        }
        for text in [
            "[]",
            "null",
            r#"["1.0.0","2.0.0"]"#,
            r#"{"error":{"code":"EPERM"}}"#,
            r#""latest""#,
        ] {
            assert!(parse_latest(text).is_err());
        }
    }
    #[test]
    fn scoped_cache_requests_keep_separate_keys() -> std::io::Result<()> {
        let root = std::env::temp_dir().join(format!("atlas-npx-test-{}", std::process::id()));
        fs::create_dir(&root)?;
        for (key, request, pinned) in [
            ("110f701c48e68d66", "@org/mcp", false),
            ("110f701c48e68d67", "@org/mcp@latest", false),
            ("110f701c48e68d68", "@org/mcp@0.21.0", true),
        ] {
            let dir = root.join(key);
            let package = dir.join("node_modules/@org/mcp");
            fs::create_dir_all(&package)?;
            fs::write(dir.join("package.json"),serde_json::json!({"_npx":{"packages":[request]},"dependencies":{"@org/mcp":"^0.21.0"}}).to_string())?;
            fs::write(
                package.join("package.json"),
                r#"{"name":"@org/mcp","version":"0.21.0"}"#,
            )?;
            let item = entry(&dir).unwrap();
            assert_eq!(item.pinned, pinned);
            assert_eq!(item.upgradable, !pinned);
            assert_eq!(item.id, key);
        }
        fs::remove_dir_all(root)
    }
    #[test]
    fn exact_and_floating_are_distinct() {
        let mut p = Item {
            id: "1234567890abcdef".into(),
            name: "@scope/test".into(),
            current: "1.2.3".into(),
            detail: "@scope/test@latest".into(),
            managed: true,
            upgradable: true,
            ..Item::default()
        };
        let (target, lines) = steps("pin", &p).unwrap();
        assert_eq!(target, "@scope/test@1.2.3");
        assert!(lines[0].ends_with("--call=:"));
        assert_eq!(lines[1], "npm cache npx rm 1234567890abcdef");
        p.pinned = true;
        p.upgradable = false;
        assert!(steps("upgrade", &p).is_err());
        assert_eq!(steps("unpin", &p).unwrap().0, "@scope/test@latest");
        p.id = "--all".into();
        assert!(steps("remove", &p).is_err());
    }
}
