use super::{Manager, Manager::*, valid};
use serde::Serialize;
use serde_json::Value;
use std::{fs, path::Path};

#[derive(Default, Serialize)]
pub(crate) struct Item {
    pub id: String,
    pub name: String,
    current: String,
    latest: String,
    detail: String,
    path: String,
    pub managed: bool,
    pub upgradable: bool,
}
fn row(m: Manager, id: &str, version: &str) -> Item {
    let managed = m != Mas
        && valid(m, id)
        && !(matches!(m, Bun | Npm)
            && matches!(id, "node" | "npm" | "npx" | "bun" | "bunx" | "corepack"));
    Item {
        id: id.into(),
        name: id.into(),
        current: version.into(),
        managed,
        upgradable: managed,
        ..Item::default()
    }
}
fn json(text: &str) -> Result<Value, String> {
    serde_json::from_str(text).map_err(|e| e.to_string())
}
fn file(path: &Path) -> Result<Value, String> {
    match fs::read_to_string(path) {
        Ok(text) => json(&text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Value::Null),
        Err(e) => Err(e.to_string()),
    }
}
fn field<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

pub(super) fn cargo(home: &Path) -> Result<Vec<Item>, String> {
    let root = std::env::var_os("CARGO_INSTALL_ROOT")
        .or_else(|| std::env::var_os("CARGO_HOME"))
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| home.join(".cargo"));
    let data = file(&root.join(".crates2.json"))?;
    let mut items = Vec::new();
    for (key, v) in data["installs"].as_object().into_iter().flatten() {
        let mut words = key.split_whitespace();
        let (Some(name), Some(version)) = (words.next(), words.next()) else {
            continue;
        };
        let mut item = row(Cargo, name, version);
        item.upgradable &= key.contains("registry+https://github.com/rust-lang/crates.io-index");
        item.path = root.join("bin").display().to_string();
        item.detail = v["bins"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .collect::<Vec<_>>()
            .join(", ");
        items.push(item);
    }
    Ok(items)
}

pub(super) fn tools(text: &str) -> Vec<Item> {
    let mut items: Vec<Item> = vec![];
    for line in text.lines() {
        if let Some(bin) = line.strip_prefix("- ") {
            if let Some(item) = items.last_mut() {
                item.detail.push_str(bin);
                item.detail.push('\n');
            }
        } else if let Some((name, version)) = line.split_once(" v") {
            let mut p = row(
                Uv,
                name,
                version.split_whitespace().next().unwrap_or_default(),
            );
            if let Some((_, latest)) = version.split_once("[latest: ") {
                p.latest = latest.trim_end_matches(']').into();
            }
            items.push(p)
        }
    }
    items
}
pub(super) fn npm(text: &str) -> Result<Vec<Item>, String> {
    let data = json(text)?;
    Ok(data["dependencies"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(id, v)| {
            let mut item = row(Npm, id, field(v, "version"));
            item.upgradable &= v["link"] != true;
            item
        })
        .collect())
}
pub(super) fn bun(text: &str) -> Vec<Item> {
    text.lines()
        .filter_map(|line| {
            let spec = line.trim_start_matches([' ', '├', '└', '─', '│', '+']);
            let (name, version) = spec
                .split_once(' ')
                .map_or(spec, |(a, _)| a)
                .rsplit_once('@')?;
            valid(Bun, name).then(|| row(Bun, name, version))
        })
        .collect()
}
pub(super) fn apps(text: &str) -> Result<Vec<Item>, String> {
    let mut items = vec![];
    for line in text.lines().filter(|s| !s.trim().is_empty()) {
        let v = json(line)?;
        let id = v["adamID"]
            .as_u64()
            .map(|v| v.to_string())
            .unwrap_or_else(|| field(&v, "adamID").to_owned());
        if !super::numeric(&id) {
            continue;
        }
        let mut p = row(Mas, &id, field(&v, "version"));
        p.name = field(&v, "displayName").to_owned();
        if p.name.is_empty() {
            p.name = field(&v, "name").to_owned();
        }
        p.detail = format!(
            "{} · {}",
            if v["category"].is_string() {
                field(&v, "category")
            } else {
                field(&v, "developerName")
            },
            field(&v, "bundleID")
        );
        p.path = field(&v, "path")
            .trim_start_matches("/System/Volumes/Data")
            .into();
        items.push(p)
    }
    Ok(items)
}
pub(super) fn skills(home: &Path) -> Result<Vec<Item>, String> {
    let base = home.join(".agents");
    let lock = std::env::var_os("XDG_STATE_HOME")
        .filter(|s| !s.is_empty())
        .map(|p| std::path::PathBuf::from(p).join("skills"))
        .unwrap_or_else(|| base.clone());
    skill_records(&base, &lock)
}
fn skill_records(base: &Path, lock: &Path) -> Result<Vec<Item>, String> {
    let data = file(&lock.join(".skill-lock.json"))?;
    let mut items = vec![];
    for (name, v) in data["skills"].as_object().into_iter().flatten() {
        if name.contains('/') || matches!(name.as_str(), "." | "..") {
            continue;
        }
        let mut p = row(
            Skills,
            name,
            &field(v, "commit").chars().take(10).collect::<String>(),
        );
        p.detail = field(v, "source").into();
        let dir = base.join("skills").join(name);
        if dir.join("SKILL.md").is_file() {
            p.path = dir.display().to_string();
        }
        if p.current.is_empty() {
            p.current = field(v, "updatedAt").chars().take(10).collect();
        }
        items.push(p);
    }
    if let Ok(entries) = fs::read_dir(base.join("skills")) {
        for entry in entries.flatten() {
            let id = entry.file_name().to_string_lossy().into_owned();
            if entry.path().join("SKILL.md").is_file() && !items.iter().any(|p| p.id == id) {
                items.push(Item {
                    id: id.clone(),
                    name: id,
                    path: entry.path().display().to_string(),
                    ..Item::default()
                });
            }
        }
    }
    Ok(items)
}

pub(super) fn updates(manager: Manager, items: &mut [Item], text: &str) -> Result<(), String> {
    if manager == Npm {
        let data = json(text)?;
        if !data["error"].is_null() {
            return Err(data["error"].to_string());
        }
        for p in items {
            p.latest = field(&data[&p.id], "wanted").into();
            if p.latest == p.current {
                p.latest.clear();
            }
        }
        return Ok(());
    }
    if manager == Uv {
        for item in tools(text) {
            if let Some(p) = items.iter_mut().find(|p| p.id == item.id) {
                p.latest = item.latest;
            }
        }
        return Ok(());
    }
    for line in text.lines() {
        let words = line
            .split([' ', '│', '|', '\t'])
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>();
        let Some(p) = items
            .iter_mut()
            .find(|p| Some(&p.id.as_str()) == words.first())
        else {
            continue;
        };
        let next = match manager {
            Cargo if words.get(3) == Some(&"Yes") => {
                words.get(2).map(|v| v.trim_start_matches('v'))
            }
            Bun => words.get(2).copied(),
            Mas => line
                .rsplit_once(" -> ")
                .map(|(_, v)| v.trim_end_matches(')')),
            _ => None,
        };
        if let Some(v) = next
            && v != p.current
        {
            p.latest = v.to_owned();
        }
    }
    Ok(())
}

pub(super) fn catalog(m: Manager, q: &str) -> Result<Vec<Item>, String> {
    use super::read;
    let mut rows = match m {
        Skills => {
            let query = tauri::Url::parse_with_params(
                "https://skills.sh/api/search",
                [("q", q), ("limit", "30")],
            )
            .map_err(|_| "invalid")?;
            let data = crate::brew::catalog::fetch(query.as_str())?;
            data["skills"]
                .as_array()
                .ok_or("invalid")?
                .iter()
                .filter_map(|v| {
                    let url = format!("https://skills.sh/{}", field(v, "id"));
                    super::skill_url(&url).ok()?;
                    let mut p = row(Skills, field(v, "skillId"), "");
                    p.id = url;
                    p.detail = field(v, "source").into();
                    p.current = v["installs"]
                        .as_u64()
                        .map(|v| v.to_string())
                        .unwrap_or_default();
                    Some(p)
                })
                .collect()
        }
        Mas => apps(&read("mas", &["search", "--json", q])?)?,
        Cargo => read("cargo", &["search", "--limit", "25", q])?
            .lines()
            .filter_map(|line| {
                let (name, rest) = line.split_once(" = ")?;
                let (version, detail) = rest.trim_start_matches('"').split_once('"')?;
                let mut p = row(m, name, version);
                p.detail = detail.trim_start_matches([' ', '#']).into();
                Some(p)
            })
            .collect(),
        Bun | Npm => {
            let data = json(&read("npm", &["search", "--json", "--searchlimit=25", q])?)?;
            data.as_array()
                .into_iter()
                .flatten()
                .map(|v| {
                    let mut p = row(m, field(v, "name"), field(v, "version"));
                    p.detail = field(v, "description").into();
                    p
                })
                .collect()
        }
        Uv if valid(m, q) => {
            let data = crate::brew::catalog::fetch(&format!("https://pypi.org/pypi/{q}/json"))?;
            let info = &data["info"];
            let mut p = row(m, field(info, "name"), field(info, "version"));
            p.detail = field(info, "summary").into();
            vec![p]
        }
        _ => return Err("invalid".into()),
    };
    rows.retain(|p| !p.id.is_empty());
    for p in &mut rows {
        p.latest = std::mem::take(&mut p.current);
    }
    Ok(rows)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn global_skill_lock_only_allows_tracked_skills() {
        let root = std::env::temp_dir().join(format!("atlas-skill-test-{}", std::process::id()));
        let base = root.join(".agents");
        fs::create_dir_all(base.join("skills/local")).unwrap();
        fs::write(base.join("skills/local/SKILL.md"), "demo").unwrap();
        fs::write(base.join(".skill-lock.json"),r#"{"skills":{"reddit-automation":{"source":"flowkit-labs/skills","updatedAt":"2026-10-14T00:00:00Z"}}}"#).unwrap();
        let items = skill_records(&base, &base).unwrap();
        fs::remove_dir_all(root).unwrap();
        assert!(items.iter().any(|p| p.id == "reddit-automation"
            && p.managed
            && p.detail == "flowkit-labs/skills"));
        assert!(items.iter().any(|p| p.id == "local" && !p.managed));
    }
    #[test]
    fn native_formats() {
        let mut c = vec![row(Cargo, "abc", "1")];
        updates(Cargo, &mut c, "abc  v1  v2 Yes").unwrap();
        assert_eq!(c[0].latest, "2");
        let u = tools("ruff v1 [latest: 2]\n- ruff");
        assert_eq!(u[0].latest, "2");
        let mut n = npm(r#"{"dependencies":{"@org/cli":{"version":"1"}}}"#).unwrap();
        updates(Npm, &mut n, r#"{"@org/cli":{"wanted":"2"}}"#).unwrap();
        assert_eq!(n[0].latest, "2");
        let mut b = bun("└── @org/cli@1");
        updates(Bun, &mut b, "│ @org/cli │ 1 │ 2 │ 3 │").unwrap();
        assert_eq!(b[0].latest, "2");
        let mut a = apps(r#"{"adamID":42,"displayName":"My App","version":"1"}"#).unwrap();
        updates(Mas, &mut a, "42 My App (1 -> 2)").unwrap();
        assert_eq!(a[0].latest, "2");
    }
}
