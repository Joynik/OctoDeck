use super::{Item, part, read};
use serde_json::Value;
use std::{
    ffi::OsStr,
    path::{Path, PathBuf},
    process::Command,
};

// GUI launches may lack shell activation. Flutter can supply dart without a dart plugin.
pub(super) fn dart_path(mise: &Path, path: &OsStr) -> Option<PathBuf> {
    let output = super::journal::query(
        Command::new(mise)
            .current_dir("/")
            .env("PATH", path)
            .env("MISE_OFFLINE", "1")
            .env("NO_COLOR", "1")
            .args(["which", "dart"]),
        2,
    )
    .ok()?;
    if !output.status.success() {
        return None;
    }
    let path = PathBuf::from(
        std::str::from_utf8(&output.stdout)
            .ok()?
            .trim_end_matches(['\r', '\n']),
    );
    crate::local_paths::valid("dart", &path).then_some(path)
}

pub(super) fn list() -> Result<Vec<Item>, String> {
    parse(&read("mise", &["ls", "--installed", "--json"])?)
}
fn parse(text: &str) -> Result<Vec<Item>, String> {
    let data: Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    let mut rows = vec![];
    for (tool, versions) in data.as_object().ok_or("invalid")? {
        for record in versions.as_array().ok_or("invalid")? {
            let Some(version) = record["version"].as_str() else {
                continue;
            };
            if record["installed"] == false {
                continue;
            }
            let path = record["install_path"].as_str().unwrap_or_default();
            rows.push(Item {
                id: format!("{tool}@{version}"),
                name: tool.clone(),
                current: version.into(),
                path: path.into(),
                detail: path.into(),
                managed: part(tool)
                    && part(version)
                    && !version.contains("..")
                    && record["symlinked_to"].is_null(),
                ..Item::default()
            });
        }
    }
    Ok(rows)
}

fn apply(items: &mut [Item], data: &Value) -> Result<(), String> {
    for (name, status) in data.as_object().ok_or("invalid")? {
        let Some(latest) = status["latest"].as_str().filter(|v| part(v)) else {
            continue;
        };
        if !items.iter().any(|p| p.name == *name && p.current == latest)
            && let Some(p) = items
                .iter_mut()
                .find(|p| p.managed && p.name == *name && status["current"] == p.current)
        {
            p.latest = latest.into();
            p.upgradable = true;
        }
    }
    Ok(())
}

pub(super) fn check(items: &mut [Item]) -> Result<(), String> {
    let text = read("mise", &["outdated", "--global", "--inactive", "--json"])?;
    apply(
        items,
        &serde_json::from_str(&text).map_err(|e| e.to_string())?,
    )
}

fn registry() -> Result<Vec<Value>, String> {
    serde_json::from_str(&read("mise", &["registry", "--json"])?).map_err(|e| e.to_string())
}
pub(super) fn search(query: &str) -> Result<Vec<Item>, String> {
    let (term, version) = query.split_once('@').unwrap_or((query, "latest"));
    if !part(version) || version.contains("..") {
        return Err("invalid".into());
    }
    let needle = term.to_lowercase();
    let mut rows: Vec<_> = registry()?
        .iter()
        .filter_map(|r| {
            let name = r["short"].as_str()?;
            let desc = r["description"].as_str().unwrap_or_default();
            if !part(name)
                || !(name.to_lowercase().contains(&needle) || desc.to_lowercase().contains(&needle))
            {
                return None;
            }
            Some(Item {
                id: format!("{name}@{version}"),
                name: name.into(),
                latest: version.into(),
                detail: desc.into(),
                managed: true,
                ..Item::default()
            })
        })
        .collect();
    rows.sort_by_key(|p| p.name != term);
    rows.truncate(60);
    Ok(rows)
}
pub(super) fn plan(op: &str, id: &str) -> Result<String, String> {
    let (name, version) = id.split_once('@').ok_or("invalid")?;
    if !part(name) || !part(version) || version.contains("..") {
        return Err("invalid".into());
    }
    match op {
        "install" if registry()?.iter().any(|r| r["short"] == name) => {
            Ok(format!("mise install {id}"))
        }
        "remove" if list()?.iter().any(|p| p.id == id && p.managed) => {
            Ok(format!("mise uninstall {id}"))
        }
        "upgrade" => {
            let mut rows = list()?;
            check(&mut rows)?;
            let row = rows
                .iter()
                .find(|p| p.id == id && p.upgradable)
                .ok_or("stale")?;
            Ok(format!("mise install {name}@{}", row.latest))
        }
        _ => Err("stale".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn matches_installed_versions_separately() {
        let mut rows=parse(r#"{"node":[{"version":"20.1.0"},{"version":"22.1.0"},{"version":"24","installed":false}]}"#).unwrap();
        apply(
            &mut rows,
            &serde_json::json!({"node":{"current":"22.1.0","latest":"22.2.0"}}),
        )
        .unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].id, "node@20.1.0");
        assert!(rows[0].latest.is_empty());
        assert_eq!(rows[1].latest, "22.2.0");
        assert!(plan("remove", "node@--all").is_err());
    }
}
