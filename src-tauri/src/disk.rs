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
        "formula" => return Some("/opt/homebrew/Cellar".into()),
        "cask" => return Some("/opt/homebrew/Caskroom".into()),
        "brewCache" => "Library/Caches/Homebrew",
        "brewLogs" => "Library/Logs/Homebrew",
        "cargo" => ".cargo",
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
fn measure(root: &Path) -> Option<u64> {
    let info = root.symlink_metadata().ok()?;
    if !info.is_dir() {
        return None;
    }
    let mut pending = vec![root.to_owned()];
    let mut links = HashSet::new();
    let mut size = 0u64;
    while let Some(dir) = pending.pop() {
        for entry in fs::read_dir(dir).ok()? {
            let entry = entry.ok()?;
            let metadata = entry.metadata().ok()?;
            if metadata.dev() != info.dev() {
                continue;
            }
            if metadata.is_dir() {
                pending.push(entry.path());
            } else if metadata.is_file() && (metadata.nlink() == 1 || links.insert(metadata.ino()))
            {
                size = size.saturating_add(metadata.blocks().saturating_mul(512));
            }
        }
    }
    Some(size)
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
}
#[tauri::command]
pub(crate) async fn disk_usage(key: String, refresh: bool) -> Result<Usage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = location(&key).ok_or("invalid")?;
        let cache = storage::root()
            .map_err(|e| e.to_string())?
            .join(format!("cache/usage-{key}.json"));
        let mut usage: Usage = fs::read(&cache)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        if refresh
            && !usage
                .points
                .last()
                .is_some_and(|(time, _)| *time <= now && now - time < 3600)
        {
            let size = measure(&path);
            usage.available = size.is_some();
            if let Some(bytes) = size {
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
