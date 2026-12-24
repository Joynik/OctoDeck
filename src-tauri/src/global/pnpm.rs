use super::{Item, Npm, npx, read, valid};
use serde_json::Value;
use std::{fs, path::Path};

// pnpm 11+ aggregates global groups in list output. Removing one member removes its whole group.
fn single(root: &Path, id: &str) -> bool {
    if root
        .file_name()
        .and_then(|p| p.to_str())
        .is_none_or(|n| n != "v11")
    {
        return true;
    }
    let Ok(root) = root.canonicalize() else {
        return false;
    };
    let Ok(dirs) = fs::read_dir(&root) else {
        return false;
    };
    for entry in dirs.flatten().filter(|e| e.path().is_symlink()) {
        let Ok(path) = entry.path().canonicalize() else {
            continue;
        };
        if path.parent() != Some(root.as_path()) {
            continue;
        }
        if let Some(data) = npx::manifest(&path.join("package.json"))
            && let Some(deps) = data["dependencies"].as_object()
            && deps.contains_key(id)
        {
            return deps.len() == 1;
        }
    }
    false
}
fn parse(raw: &str) -> Result<Vec<Item>, String> {
    let data: Vec<Value> = serde_json::from_str(raw).map_err(|e| e.to_string())?;
    let mut rows = vec![];
    for group in data {
        let root = Path::new(group["path"].as_str().ok_or("invalid")?);
        for (id, info) in group["dependencies"].as_object().into_iter().flatten() {
            let Some(version) = info["version"].as_str() else {
                continue;
            };
            let managed = valid(Npm, id)
                && !matches!(
                    id.as_str(),
                    "node" | "pnpm" | "npm" | "corepack" | "bun" | "npx"
                )
                && npx::version(version)
                && info["link"] != true
                && single(root, id);
            rows.push(Item {
                id: id.clone(),
                name: id.clone(),
                current: version.into(),
                managed,
                upgradable: managed,
                path: info["path"].as_str().unwrap_or_default().into(),
                ..Item::default()
            });
        }
    }
    Ok(rows)
}
pub(super) fn list() -> Result<Vec<Item>, String> {
    parse(&read("pnpm", &["list", "-g", "--json", "--depth=0"])?)
}
pub(super) fn search(q: &str) -> Result<Vec<Item>, String> {
    let data: Value = serde_json::from_str(&read(
        "pnpm",
        &["search", "--json", "--search-limit", "25", q],
    )?)
    .map_err(|e| e.to_string())?;
    Ok(data
        .as_array()
        .ok_or("invalid")?
        .iter()
        .filter_map(|r| {
            let p = r.get("package").unwrap_or(r);
            let id = p["name"].as_str()?;
            if !valid(Npm, id) {
                return None;
            }
            Some(Item {
                id: id.into(),
                name: id.into(),
                latest: p["version"].as_str()?.into(),
                detail: p["description"].as_str().unwrap_or_default().into(),
                managed: true,
                ..Item::default()
            })
        })
        .collect())
}
pub(super) fn check(items: &mut [Item]) -> Result<(), String> {
    let data: Value = serde_json::from_str(&read("pnpm", &["outdated", "-g", "--json"])?)
        .map_err(|e| e.to_string())?;
    apply(items, &data)
}
fn apply(items: &mut [Item], data: &Value) -> Result<(), String> {
    let rows = data.as_object().ok_or("invalid")?;
    for p in items.iter_mut().filter(|p| p.managed) {
        if let Some(row) = rows.get(&p.id)
            && let Some(latest) = row["latest"].as_str()
            && latest != p.current
        {
            p.latest = latest.into();
        }
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scoped_and_linked_tools() {
        let mut rows=parse(r#"[{"path":"/example/v10","dependencies":{"@org/name":{"version":"1.2.3"},"linked":{"version":"link:somewhere"}}}]"#).unwrap();
        apply(
            &mut rows,
            &serde_json::json!({"@org/name":{"latest":"2.0.0"}}),
        )
        .unwrap();
        assert!(rows.iter().any(|p| p.latest == "2.0.0"));
        assert!(rows.iter().any(|p| p.id == "linked" && !p.managed));
    }
    #[test]
    fn grouped_installs_are_read_only() -> std::io::Result<()> {
        let root = std::env::temp_dir().join(format!("atlas-pnpm-{}", std::process::id()));
        let base = root.join("v11");
        fs::create_dir(&root)?;
        fs::create_dir_all(base.join("target"))?;
        std::os::unix::fs::symlink("target", base.join("group"))?;
        fs::write(
            base.join("target/package.json"),
            r#"{"dependencies":{"a":"1","b":"2"}}"#,
        )?;
        assert!(!single(&base, "a"));
        fs::write(
            base.join("target/package.json"),
            r#"{"dependencies":{"a":"1"}}"#,
        )?;
        assert!(single(&base, "a"));
        fs::remove_dir_all(root)
    }
}
