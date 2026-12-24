use serde::Serialize;
use std::{fs, path::Path, time::UNIX_EPOCH};

#[derive(Serialize)]
pub(crate) struct Change {
    name: String,
    version: String,
    cask: bool,
    modified: u64,
}

#[derive(Default, Serialize)]
pub(crate) struct Report {
    rows: Vec<Change>,
    incomplete: bool,
}

fn directories(root: &Path, incomplete: &mut bool) -> Vec<std::path::PathBuf> {
    let mut dirs = Vec::new();
    match fs::read_dir(root) {
        Ok(entries) => {
            for entry in entries {
                match entry.and_then(|e| Ok((e.file_type()?, e.path()))) {
                    Ok((kind, path)) if kind.is_dir() => dirs.push(path),
                    Err(_) => *incomplete = true,
                    _ => {}
                }
            }
        }
        Err(e) => *incomplete |= e.kind() != std::io::ErrorKind::NotFound,
    }
    dirs
}

fn scan(prefix: &Path) -> Report {
    let mut result = Report::default();
    for (folder, cask) in [("Cellar", false), ("Caskroom", true)] {
        for package in directories(&prefix.join(folder), &mut result.incomplete) {
            let name = package.file_name().unwrap_or_default().to_string_lossy();
            let dirs = if cask {
                vec![package.join(".metadata")]
            } else {
                directories(&package, &mut result.incomplete)
            };
            for dir in dirs {
                if dir.is_symlink() {
                    continue;
                }
                let path = dir.join("INSTALL_RECEIPT.json");
                let meta = match fs::symlink_metadata(&path) {
                    Ok(m) if m.is_file() => m,
                    Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                        result.incomplete = true;
                        continue;
                    }
                    _ => continue,
                };
                let Some(time) = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                else {
                    result.incomplete = true;
                    continue;
                };
                let version = if cask {
                    fs::read(&path)
                        .ok()
                        .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
                        .and_then(|v| v["source"]["version"].as_str().map(str::to_owned))
                        .unwrap_or_default()
                } else {
                    dir.file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned()
                };
                result.rows.push(Change {
                    name: name.to_string(),
                    version,
                    cask,
                    modified: time.as_millis() as u64,
                });
            }
        }
    }
    result
        .rows
        .sort_by_key(|row| std::cmp::Reverse(row.modified));
    result
}

#[tauri::command]
pub(crate) async fn receipt_changes() -> Result<Report, String> {
    tauri::async_runtime::spawn_blocking(|| scan(&crate::local_paths::brew_prefix()))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_retained_versions_and_cask_metadata_only() -> std::io::Result<()> {
        let root = std::env::temp_dir().join(format!("atlas-receipts-{}", std::process::id()));
        fs::create_dir(&root)?;
        for dir in [
            "Cellar/pi/1",
            "Cellar/pi/2",
            "Caskroom/demo/.metadata",
            "Caskroom/demo/2/demo.app",
        ] {
            let path = root.join(dir);
            fs::create_dir_all(&path)?;
            fs::write(
                path.join("INSTALL_RECEIPT.json"),
                r#"{"source":{"version":"3"}}"#,
            )?;
        }
        let report = scan(&root);
        fs::remove_dir_all(root)?;
        assert!(!report.incomplete);
        assert_eq!(report.rows.len(), 3);
        assert!(
            report
                .rows
                .iter()
                .any(|r| r.cask && r.version == "3" && r.name == "demo")
        );
        assert!(
            report
                .rows
                .windows(2)
                .all(|w| w[0].modified >= w[1].modified)
        );
        Ok(())
    }
}
