use super::{Manager, Manager::*, valid};
use serde::Serialize;
use serde_json::Value;
use std::{fs, path::Path};

#[derive(Default, Serialize)]
pub(crate) struct Item {
    #[serde(skip_serializing_if = "String::is_empty")]
    pub(super) digest: String,
    pub id: String,
    pub name: String,
    pub(super) current: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(super) cached: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(super) cached_paths: Vec<String>,
    pub(super) pinned: bool,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub(super) mise_request: String,
    pub(super) origin: String,
    pub(super) latest: String,
    pub(super) detail: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub(super) summary: String,
    pub(super) path: String,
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
        item.upgradable &= matches!(
            words.next(),
            Some(
                "(registry+https://github.com/rust-lang/crates.io-index)"
                    | "(sparse+https://index.crates.io/)"
            )
        ) && words.next().is_none();
        if item.upgradable {
            item.origin = "crates.io".into();
        }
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
            if let Some((_, value)) = version.split_once("[required:") {
                let spec = value.trim().trim_end_matches(']').trim();
                if spec.contains("://") || spec.starts_with('/') || spec.starts_with("git+") {
                    // Never expose credentials, query parameters or local source paths.
                    p.upgradable = false;
                    let git = spec.starts_with("git+");
                    let url = tauri::Url::parse(spec.trim_start_matches("git+")).ok();
                    p.origin = url
                        .as_ref()
                        .and_then(|u| {
                            u.host_str().map(|h| {
                                format!("{}{}{}", if git { "Git · " } else { "" }, h, u.path())
                            })
                        })
                        .unwrap_or_else(|| "URL".into());
                    if git && let Some((_, rev)) = p.origin.rsplit_once('@') {
                        p.pinned = rev.trim_start_matches('v') == p.current
                            || (rev.len() >= 7 && rev.bytes().all(|b| b.is_ascii_hexdigit()));
                    }
                } else if spec.starts_with("==") && !spec.contains('*') {
                    p.pinned = true;
                    p.upgradable = false;
                    p.origin = spec.into();
                }
            }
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
            let resolved = field(v, "resolved");
            if resolved.starts_with("file:") || v["link"] == true {
                item.upgradable = false;
                item.origin = if resolved.starts_with("file:") {
                    resolved.into()
                } else {
                    "npm link".into()
                };
            }
            item.path = field(v, "path").into();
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
// Only inspect a bounded prefix. Never expose the skill instructions.
fn skill_summary(path: &Path) -> Option<String> {
    use std::{io::Read, os::unix::fs::OpenOptionsExt};
    let file = fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
        .ok()?;
    if !file.metadata().ok()?.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(8192).read_to_end(&mut bytes).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    let mut lines = text.lines();
    if lines.next()?.trim() != "---" {
        return None;
    }
    let mut header = lines.take_while(|line| line.trim() != "---");
    let first = header.find_map(|s| s.strip_prefix("description:"))?.trim();
    let mut summary = String::new();
    if !first.starts_with(['|', '>']) {
        summary.push_str(first);
    }
    for line in header.take_while(|s| s.is_empty() || s.starts_with(char::is_whitespace)) {
        summary.push(' ');
        summary.push_str(line.trim());
    }
    let value = summary.trim().trim_matches(['\x27', '"']);
    Some(value.chars().take(480).collect())
}
fn skill_records(base: &Path, lock: &Path) -> Result<Vec<Item>, String> {
    let data = file(&lock.join(".skill-lock.json"))?;
    let mut items = vec![];
    for (name, v) in data["skills"].as_object().into_iter().flatten() {
        if name.contains('/') || matches!(name.as_str(), "." | "..") {
            continue;
        }
        let directory = base.join("skills").join(name);
        if directory.is_symlink() || !directory.join("SKILL.md").is_file() {
            continue;
        }
        let mut p = row(
            Skills,
            name,
            &field(v, "commit").chars().take(10).collect::<String>(),
        );
        p.detail = field(v, "source").into();
        if p.current.is_empty() {
            p.current = field(v, "updatedAt").chars().take(10).collect();
        }
        items.push(p);
    }
    let home = base.parent().ok_or("HOME")?;
    for (folder, agent) in [
        (".agents/skills", "skills.sh"),
        (".codex/skills", "Codex"),
        (".claude/skills", "Claude Code"),
        (".config/opencode/skills", "OpenCode"),
        (".cursor/skills", "Cursor"),
        (".gemini/skills", "Gemini"),
        (".pi/agent/skills", "Pi"),
    ] {
        let Ok(entries) = fs::read_dir(home.join(folder)) else {
            continue;
        };
        for entry in entries.flatten() {
            let id = entry.file_name().to_string_lossy().into_owned();
            if id.starts_with('.') || !entry.path().join("SKILL.md").is_file() {
                continue;
            }
            let index = items.iter().position(|p| p.id == id).unwrap_or_else(|| {
                items.push(Item {
                    id: id.clone(),
                    name: id.clone(),
                    ..Item::default()
                });
                items.len() - 1
            });
            let p = &mut items[index];
            if p.summary.is_empty() {
                p.summary = skill_summary(&entry.path().join("SKILL.md")).unwrap_or_default();
            }
            if !p.path.is_empty() {
                p.path.push('\n');
            }
            p.path.push_str(&entry.path().display().to_string());
            if !p.managed {
                if !p.detail.is_empty() {
                    p.detail.push_str(" · ");
                }
                p.detail.push_str(agent);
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
            if let Some(p) = items.iter_mut().find(|p| p.id == item.id && p.upgradable) {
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
        Rustup => return super::rustup::search(q),
        Android => return super::android::search(q),
        Mise => return super::mise::search(q),
        Pnpm => return super::pnpm::search(q),
        Go => return super::go::catalog(q),
        Dart => return super::dart::catalog(q).map(|p| vec![p]),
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
        Bun | Npm | Npx | Bunx => {
            let data = json(&read("npm", &["search", "--json", "--searchlimit=25", q])?)?;
            data.as_array()
                .into_iter()
                .flatten()
                .map(|v| {
                    let mut p = row(
                        if m == Npx { Npm } else { m },
                        field(v, "name"),
                        field(v, "version"),
                    );
                    p.detail = field(v, "description").into();
                    p
                })
                .collect()
        }
        Uv | Uvx | Pip | Pipx if valid(m, q) => {
            let data = crate::brew::catalog::fetch(&format!("https://pypi.org/pypi/{q}/json"))?;
            let info = &data["info"];
            let mut p = row(m, field(info, "name"), field(info, "version"));
            if matches!(m, Pip | Pipx) {
                p.id = super::python::normalize(&p.name);
                if p.id != super::python::normalize(q) || !valid(m, &p.id) {
                    return Err("invalid".into());
                }
            }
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
    fn linked_npm_installations_preserve_the_original_source_for_review() {
        let rows = npm(r#"{"dependencies":{"demo":{"version":"1","link":true,"resolved":"file:/Volumes/Tools/demo"}}}"#).unwrap();
        assert_eq!(rows[0].origin, "file:/Volumes/Tools/demo");
        assert!(!rows[0].upgradable);
    }
    #[test]
    fn global_skill_lock_only_allows_tracked_skills() {
        let root = std::env::temp_dir().join(format!("atlas-skill-test-{}", std::process::id()));
        let base = root.join(".agents");
        fs::create_dir_all(base.join("skills/local")).unwrap();
        fs::write(base.join("skills/local/SKILL.md"), "---\nname: local\ndescription: >-\n  Local skill\n  description.\nlicense: MIT\n---\nPrivate body").unwrap();
        fs::create_dir_all(base.join("skills/reddit-automation")).unwrap();
        fs::write(base.join("skills/reddit-automation/SKILL.md"), "demo").unwrap();
        fs::write(base.join(".skill-lock.json"),r#"{"skills":{"ghost":{},"reddit-automation":{"source":"flowkit-labs/skills","updatedAt":"2026-10-14T00:00:00Z"}}}"#).unwrap();
        fs::create_dir_all(root.join(".codex/skills")).unwrap();
        std::os::unix::fs::symlink(base.join("skills/local"), root.join(".codex/skills/local"))
            .unwrap();
        fs::create_dir_all(root.join(".codex/skills/only-codex")).unwrap();
        fs::write(root.join(".codex/skills/only-codex/SKILL.md"), "demo").unwrap();
        let items = skill_records(&base, &base).unwrap();
        assert_eq!(items.len(), 3);
        assert!(items.iter().any(|p| p.id == "local"
            && p.path.lines().count() == 2
            && p.summary == "Local skill description."
            && p.detail.contains("Codex")));
        assert!(items.iter().any(|p| p.id == "only-codex" && !p.managed));
        fs::remove_dir_all(root).unwrap();
        assert!(items.iter().any(|p| p.id == "reddit-automation"
            && p.managed
            && p.detail == "flowkit-labs/skills"));
        assert!(items.iter().any(|p| p.id == "local" && !p.managed));
    }
    #[test]
    fn uv_respects_direct_sources_and_exact_versions() {
        let mut rows = tools(
            "blender-mcp v1.0.3 [required:  git+https://user:secret@projects.blender.org/lab/blender_mcp.git@v1.0.3#subdirectory=mcp\n]\n- blender-mcp\nfoo v1 [required: ==1]\nruff v1",
        );
        updates(
            Uv,
            &mut rows,
            "blender-mcp v1.0.3 [latest: 2.0.0]\nfoo v1 [latest: 2]\nruff v1 [latest: 2]",
        )
        .unwrap();
        assert_eq!(
            rows[0].origin,
            "Git · projects.blender.org/lab/blender_mcp.git@v1.0.3"
        );
        assert!(rows[0].pinned && !rows[0].upgradable && rows[0].latest.is_empty());
        assert!(rows[1].pinned && rows[1].latest.is_empty());
        assert_eq!(rows[2].latest, "2");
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
