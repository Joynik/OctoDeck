use crate::storage;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

fn location(key: &str) -> Option<PathBuf> {
    let relative = match key {
        "formula" => return Some(crate::local_paths::brew_prefix().join("Cellar")),
        "cask" => return Some(crate::local_paths::brew_prefix().join("Caskroom")),
        "screenshots" => return Some(storage::root().ok()?.join("screenshots")),
        "brewDownloads" => "Library/Caches/Homebrew/downloads",
        "brewCache" => "Library/Caches/Homebrew",
        "brewLogs" => "Library/Logs/Homebrew",
        "cargo" => ".cargo",
        "rustup" => ".rustup",
        "go" => "go",
        "dart" => ".pub-cache",
        "pip" => "Library/Caches/pip",
        "pipx" => ".local/share/pipx",
        "uv" => ".local/share/uv/tools",
        "uvx" => ".cache/uv",
        "npm" => ".npm/_cacache",
        "npx" => ".npm/_npx",
        "bun" => ".bun/install",
        "pnpm" => "Library/pnpm",
        "mise" => ".local/share/mise",
        "android" => "Library/Android/sdk",
        "ollama" => ".ollama/models",
        "skills" => ".agents/skills",
        _ => return None,
    };
    Some(storage::home().ok()?.join(relative))
}

// Count allocated file blocks once per inode. Never descend through a link or a mount point.
#[cfg(test)]
fn measure(root: &Path) -> Option<u64> {
    measure_roots(&[root.to_owned()], &HashSet::new()).map(|v| v.0)
}

fn measure_roots(roots: &[PathBuf], old: &HashSet<PathBuf>) -> Option<(u64, u64)> {
    let mut links = HashSet::new();
    let mut directories = HashSet::new();
    let mut size = 0u64;
    let mut older = 0u64;
    for root in roots {
        let info = root.symlink_metadata().ok()?;
        if !info.is_dir() {
            return None;
        }
        let mut pending = vec![(root.clone(), false)];
        while let Some((dir, previous)) = pending.pop() {
            if !directories.insert(dir.clone()) {
                continue;
            }
            for entry in fs::read_dir(&dir).ok()? {
                let entry = entry.ok()?;
                let metadata = entry.metadata().ok()?;
                if metadata.dev() != info.dev() {
                    continue;
                }
                if metadata.is_dir() {
                    let path = entry.path();
                    let prior = previous || (!old.is_empty() && old.contains(&path));
                    pending.push((path, prior));
                } else if metadata.is_file()
                    && (metadata.nlink() == 1 || links.insert((metadata.dev(), metadata.ino())))
                {
                    let bytes = metadata.blocks().saturating_mul(512);
                    size = size.saturating_add(bytes);
                    if previous {
                        older = older.saturating_add(bytes);
                    }
                }
            }
        }
    }
    Some((size, older))
}

fn previous_versions(cellar: &Path, current: &[PathBuf]) -> HashSet<PathBuf> {
    let active: HashSet<_> = current.iter().collect();
    current
        .iter()
        .filter_map(|dir| dir.parent())
        .filter(|rack| rack.parent() == Some(cellar))
        .filter_map(|rack| rack.read_dir().ok())
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| !active.contains(p) && p.join("INSTALL_RECEIPT.json").is_file())
        .collect()
}
#[derive(Serialize)]
pub(crate) struct Candidate {
    source: String,
    path: PathBuf,
    bytes: u64,
}

#[tauri::command]
pub(crate) async fn space_candidates(
    store: tauri::State<'_, crate::brew::Store>,
    enabled: Vec<String>,
) -> Result<Vec<Candidate>, String> {
    let inventory = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut rows = Vec::new();
        let mut add = |source: &str, path: PathBuf| {
            if let Some((bytes, _)) = measure_roots(std::slice::from_ref(&path), &HashSet::new())
                && bytes > 0
            {
                rows.push(Candidate {
                    source: source.to_owned(),
                    path,
                    bytes,
                });
            }
        };
        for id in enabled {
            if crate::global::access::blocked(&id) {
                continue;
            }
            if id == "brew" {
                if let Some(current) = inventory.installed_locations(false)
                    && let Some(root) = location("formula")
                {
                    for path in previous_versions(&root, &current) {
                        add("formula", path);
                    }
                }
                if let Some(path) = location("brewCache") {
                    add("brewCache", path);
                }
            }
            if matches!(id.as_str(), "pip" | "npm" | "uvx" | "npx")
                && let Some(path) = location(&id)
            {
                add(&id, path);
            }
        }
        rows.sort_by_key(|p| std::cmp::Reverse(p.bytes));
        rows
    })
    .await
    .map_err(|e| e.to_string())
}
fn record(points: &mut Vec<(u64, u64)>, now: u64, bytes: u64) {
    points
        .retain(|(time, _)| time / 86400 < now / 86400 && now.saturating_sub(*time) < 365 * 86400);
    points.push((now, bytes));
}
#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Usage {
    points: Vec<(u64, u64)>,
    available: bool,
    #[serde(default)]
    older: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    root: Option<PathBuf>,
}
#[tauri::command]
pub(crate) async fn disk_usage(
    store: tauri::State<'_, crate::brew::Store>,
    key: String,
    refresh: bool,
) -> Result<Usage, String> {
    let inventory = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = location(&key).ok_or("invalid")?;
        let cache = storage::root()
            .map_err(|e| e.to_string())?
            .join(format!("cache/usage-{key}.json"));
        let mut usage: Usage = fs::read(&cache)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        if matches!(key.as_str(), "formula" | "cask") && usage.root.as_ref() != Some(&path) {
            usage = Usage {
                root: Some(path.clone()),
                ..Usage::default()
            };
        }
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        if refresh
            && !crate::global::access::blocked(&key)
            && !usage
                .points
                .last()
                .is_some_and(|(time, _)| *time <= now && now - time < 3600)
        {
            let mut roots = vec![path.clone()];
            let mut old = HashSet::new();
            if key == "cask" {
                let Some(paths) = inventory.installed_locations(true) else {
                    return Ok(usage);
                };
                let allowed = crate::brew::catalog::roots();
                roots.extend(paths.into_iter().filter(|p| {
                    p.extension().is_some_and(|ext| ext == "app")
                        && p.parent()
                            .is_some_and(|base| allowed.iter().any(|r| r == base))
                        && p.is_dir()
                        && !p.is_symlink()
                }));
            } else if key == "formula" {
                let Some(paths) = inventory.installed_locations(false) else {
                    return Ok(usage);
                };
                old = previous_versions(&path, &paths);
            }
            let size = measure_roots(&roots, &old);
            usage.available = size.is_some();
            if let Some((bytes, older)) = size {
                usage.older = (key == "formula").then_some(older);
                record(&mut usage.points, now, bytes);
                storage::write(&cache, &usage).map_err(|e| e.to_string())?;
            }
        }
        Ok(usage)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;
    #[test]
    fn counts_superseded_receipts_only_within_the_same_rack() {
        let root = std::env::temp_dir().join(format!("atlas-old-{}", std::process::id()));
        let current = root.join("demo/2");
        let old = root.join("demo/1");
        for path in [&old, &current] {
            fs::create_dir_all(path).unwrap();
            fs::write(path.join("INSTALL_RECEIPT.json"), [1; 8192]).unwrap();
        }
        let previous = previous_versions(&root, &[current]);
        assert_eq!(previous, HashSet::from([old]));
        let (total, older) = measure_roots(&[root.clone(), root.clone()], &previous).unwrap();
        assert!(older > 0);
        assert_eq!(total, older * 2);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn inventory_deduplicates_links_and_skips_external_targets() {
        let root = std::env::temp_dir().join(format!("atlas-measure-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let file = root.join("data");
        fs::write(&file, [5; 8192]).unwrap();
        fs::hard_link(&file, root.join("copy")).unwrap();
        symlink(root.parent().unwrap(), root.join("external")).unwrap();
        assert_eq!(
            measure(&root),
            Some(fs::metadata(&file).unwrap().blocks() * 512)
        );
        assert_eq!(measure(&root.join("external")), None);
        assert_eq!(measure(&root.join("missing")), None);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn measurement_keys_are_fixed_and_daily_history_is_bounded() {
        assert!(location("../Documents").is_none());
        assert!(location("/").is_none());
        let mut history = Vec::new();
        for day in 0..400 {
            record(&mut history, day * 86400, day);
        }
        record(&mut history, 399 * 86400 + 3, 999);
        assert_eq!(history.len(), 365);
        assert_eq!(history.last().unwrap().1, 999);
    }
}
