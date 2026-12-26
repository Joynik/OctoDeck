use super::{Item, Uvx, access, journal, program, read, valid};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    path::{Path, PathBuf},
};
fn normalized(name: &str) -> String {
    name.to_ascii_lowercase().replace(['_', '.'], "-")
}
fn numeric(v: &str) -> Vec<u64> {
    v.split('.').map_while(|s| s.parse().ok()).collect()
}
fn directories(root: &Path) -> Result<Vec<PathBuf>, String> {
    match fs::read_dir(root) {
        Ok(entries) => Ok(entries
            .flatten()
            .map(|entry| entry.path())
            .filter(|p| p.is_dir())
            .collect()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(e) => Err(e.to_string()),
    }
}
// uv also caches environments created by other commands. Infer top-level CLIs
// from console scripts and dependencies, never run the cached Python interpreter.
fn tools(site: &Path) -> Result<Vec<Item>, String> {
    let mut dependencies = HashSet::new();
    let mut candidates = Vec::new();
    for dir in directories(site)? {
        if dir.is_symlink()
            || dir.join("METADATA").is_symlink()
            || dir.join("entry_points.txt").is_symlink()
            || dir.extension().is_none_or(|v| v != "dist-info")
        {
            continue;
        }
        let Ok(meta) = fs::read_to_string(dir.join("METADATA")) else {
            continue;
        };
        let mut name = String::new();
        let mut version = "";
        for line in meta.lines().take_while(|l| !l.is_empty()) {
            if let Some(value) = line.strip_prefix("Name: ") {
                name = normalized(value.trim())
            }
            if let Some(value) = line.strip_prefix("Version: ") {
                version = value.trim()
            }
            if let Some(value) = line.strip_prefix("Requires-Dist: ") {
                let dep = value
                    .split(|c: char| !c.is_ascii_alphanumeric() && !"-._".contains(c))
                    .next()
                    .unwrap_or_default();
                dependencies.insert(normalized(dep));
            }
        }
        if !valid(Uvx, &name) || version.is_empty() {
            continue;
        }
        let Ok(entries) = fs::read_to_string(dir.join("entry_points.txt")) else {
            continue;
        };
        let commands = entries
            .lines()
            .map(str::trim)
            .skip_while(|l| *l != "[console_scripts]")
            .skip(1)
            .take_while(|l| !l.starts_with('['))
            .filter_map(|line| line.split_once('=').map(|(a, _)| a.trim()))
            .filter(|s| valid(Uvx, s))
            .collect::<Vec<_>>();
        if commands.is_empty() {
            continue;
        }
        let managed = !dir.join("direct_url.json").exists();
        let id = if managed {
            name.clone()
        } else {
            format!("{}:{}", name, site.display())
        };
        candidates.push(Item {
            id,
            name,
            current: version.into(),
            detail: commands.join(", "),
            path: site.display().to_string(),
            managed,
            upgradable: managed,
            ..Item::default()
        });
    }
    candidates.retain(|p| !dependencies.contains(&p.name));
    Ok(candidates)
}
fn scan(root: &Path) -> Result<Vec<Item>, String> {
    let archive = root.join("archive-v0");
    let mut groups: BTreeMap<String, Vec<Item>> = BTreeMap::new();
    for bucket in directories(&root.join("environments-v2"))? {
        if bucket.is_symlink() {
            continue;
        }
        for link in directories(&bucket)? {
            let Ok(env) = link.canonicalize() else {
                continue;
            };
            if env.parent() != Some(archive.as_path()) || !env.join("pyvenv.cfg").is_file() {
                continue;
            }
            for python in directories(&env.join("lib"))? {
                let site = python.join("site-packages");
                if site.canonicalize().is_ok_and(|p| p.starts_with(&env)) {
                    for p in tools(&site)? {
                        groups.entry(p.id.clone()).or_default().push(p);
                    }
                }
            }
        }
    }
    Ok(groups
        .into_values()
        .filter_map(|mut entries| {
            entries.sort_by_cached_key(|p| std::cmp::Reverse(numeric(&p.current)));
            entries.dedup_by(|a, b| a.current == b.current);
            let paths = entries.iter().map(|p| p.path.clone()).collect();
            let versions = entries.iter().map(|p| p.current.clone()).collect();
            let mut item = entries.into_iter().next()?;
            item.cached = versions;
            item.cached_paths = paths;
            Some(item)
        })
        .collect())
}
pub(super) fn list() -> Result<Vec<Item>, String> {
    let root = access::directory(Uvx)?;
    if !root.exists() {
        return Ok(vec![]);
    }
    scan(&root.canonicalize().map_err(|e| e.to_string())?)
}
pub(super) fn check(items: &mut [Item]) -> Result<(), String> {
    let sites = items
        .iter()
        .filter(|p| p.upgradable)
        .map(|p| p.path.clone())
        .collect::<HashSet<_>>();
    for site in sites {
        let output = read(
            "uv",
            &[
                "pip",
                "list",
                "--target",
                &site,
                "--outdated",
                "--format",
                "json",
                "--no-python-downloads",
            ],
        )?;
        let rows: Vec<serde_json::Value> =
            serde_json::from_str(&output).map_err(|e| e.to_string())?;
        for row in rows {
            let name = normalized(row["name"].as_str().unwrap_or_default());
            if let Some(p) = items.iter_mut().find(|p| {
                p.path == site && p.name == name && p.upgradable && row["version"] == p.current
            }) {
                p.latest = row["latest_version"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned();
            }
        }
    }
    Ok(())
}

pub(super) fn plan(op: &str, id: &str) -> Result<String, String> {
    if !valid(Uvx, id) {
        return Err("invalid".into());
    }
    match op {
        "install" | "upgrade" => Ok(format!(
            "uvx --isolated --no-build --refresh-package {id} --from {id} /usr/bin/true"
        )),
        "remove" => Ok(format!("uv cache clean {id}")),
        _ => Err("invalid".into()),
    }
}
pub(super) fn action(op: &str, id: &str, expected: Option<&str>) -> Result<String, String> {
    let line = plan(op, id)?;
    if op != "install" && !list()?.iter().any(|p| p.id == id && p.managed) {
        return Err("stale".into());
    }
    let Some(expected) = expected else {
        return Ok(line);
    };
    if expected != line || journal::active() {
        return Err("stale".into());
    }
    let mut args = line.split_ascii_whitespace();
    let mut command = program(args.next().ok_or("invalid")?)?;
    command.args(args);
    let out = journal::tracked(&mut command, line).map_err(|e| e.to_string())?;
    let log = String::from_utf8_lossy(&out.stderr).into_owned();
    if !out.status.success() {
        return Err(format!("{} {log}", out.status));
    }
    if op != "remove" && !list()?.iter().any(|p| p.name == normalized(id)) {
        return Err("stale".into());
    }
    Ok(log)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cache_groups_versions_without_dependency_commands() -> std::io::Result<()> {
        let root = std::env::temp_dir().join(format!("atlas-uvx-{}", std::process::id()));
        let bucket = root.join("environments-v2/hash");
        fs::create_dir_all(&bucket)?;
        for v in ["2.6.4", "2.6.10"] {
            let env = root.join("archive-v0").join(v);
            for (name, extra) in [("tool", "Requires-Dist: dep>=1"), ("dep", "")] {
                let dir = env.join(format!("lib/python3.14/site-packages/{name}.dist-info"));
                fs::create_dir_all(&dir)?;
                fs::write(
                    dir.join("METADATA"),
                    format!("Name: {name}\nVersion: {v}\n{extra}"),
                )?;
                fs::write(
                    dir.join("entry_points.txt"),
                    format!("[console_scripts]\n{name} = demo:main"),
                )?;
            }
            fs::write(env.join("pyvenv.cfg"), "")?;
            std::os::unix::fs::symlink(&env, bucket.join(v))?;
        }
        let rows = scan(&root.canonicalize()?).unwrap();
        fs::remove_dir_all(root)?;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].name, "tool");
        assert_eq!(rows[0].cached, ["2.6.10", "2.6.4"]);
        Ok(())
    }
    #[test]
    fn scoped_preview_only() {
        assert_eq!(plan("remove", "demo").unwrap(), "uv cache clean demo");
        assert!(plan("upgrade", "demo").unwrap().ends_with("/usr/bin/true"));
        assert!(plan("remove", "--force").is_err());
    }
}
