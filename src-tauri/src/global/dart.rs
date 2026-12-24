use super::{Item, npx, read};
use crate::brew::catalog::fetch;
use serde_json::Value;

fn valid(name: &str) -> bool {
    name.len() <= 64
        && name.starts_with(|c: char| c.is_ascii_lowercase())
        && name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'_')
}

fn parse(text: &str) -> Vec<Item> {
    text.lines()
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            let name = parts.next()?;
            let version = parts.next()?;
            if !valid(name) || !npx::version(version) {
                return None;
            }
            let source = parts.collect::<Vec<_>>().join(" ");
            let hosted = source.is_empty();
            Some(Item {
                id: name.into(),
                name: name.into(),
                current: version.into(),
                managed: true,
                upgradable: hosted,
                detail: if hosted { "pub.dev".into() } else { source },
                ..Item::default()
            })
        })
        .collect()
}

pub(super) fn list() -> Result<Vec<Item>, String> {
    Ok(parse(&read("dart", &["pub", "global", "list"])?))
}

fn package(name: &str, data: &Value) -> Result<Item, String> {
    let release = &data["latest"];
    let spec = &release["pubspec"];
    let version = release["version"]
        .as_str()
        .filter(|s| npx::version(s))
        .ok_or("invalid")?;
    if spec["name"] != name {
        return Err("invalid".into());
    }
    Ok(Item {
        id: name.into(),
        name: name.into(),
        latest: version.into(),
        detail: spec["description"].as_str().unwrap_or_default().into(),
        managed: spec["executables"]
            .as_object()
            .is_some_and(|v| !v.is_empty()),
        ..Item::default()
    })
}

pub(super) fn catalog(name: &str) -> Result<Item, String> {
    if !valid(name) {
        return Err("invalid".into());
    }
    package(
        name,
        &fetch(&format!("https://pub.dev/api/packages/{name}"))?,
    )
}

pub(super) fn check(item: &Item) -> Result<String, String> {
    let latest = catalog(&item.id)?.latest;
    let stable = npx::numbers(&latest);
    let current = npx::numbers(&item.current);
    Ok(
        if stable > current
            || (stable == current && item.current.contains('-') && !latest.contains('-'))
        {
            latest
        } else {
            String::new()
        },
    )
}

pub(super) fn plan(op: &str, name: &str) -> Result<String, String> {
    if !valid(name) {
        return Err("invalid".into());
    }
    let action = match op {
        "install" | "upgrade" => "activate",
        "remove" => "deactivate",
        _ => return Err("invalid".into()),
    };
    Ok(format!("dart pub global {action} {name}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_git_and_local_tools_off_pub_dev() {
        let rows = parse(
            "melos 7.0.0\nlocal_tool 0.1.0 at path \"/my dir\"\nremote 1.2.3 from Git repository \"url\"\n",
        );
        assert_eq!(rows.len(), 3);
        assert!(rows[0].upgradable);
        assert!(!rows[1].upgradable && !rows[2].upgradable);
        assert_eq!(
            plan("upgrade", "melos").unwrap(),
            "dart pub global activate melos"
        );
        assert_eq!(
            plan("remove", "local_tool").unwrap(),
            "dart pub global deactivate local_tool"
        );
        for name in ["--all", "../tool", "a b", "pkg@1", ""] {
            assert!(plan("install", name).is_err());
        }
    }

    #[test]
    fn distinguishes_executables_from_libraries() {
        let mut data = serde_json::json!({"latest":{"version":"1.2.0","pubspec":{"name":"demo"}}});
        assert!(!package("demo", &data).unwrap().managed);
        data["latest"]["pubspec"]["executables"] = serde_json::json!({"demo":null});
        assert!(package("demo", &data).unwrap().managed);
        assert!(package("other", &data).is_err());
    }
}
