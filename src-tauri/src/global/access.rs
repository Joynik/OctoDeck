use super::{Manager, read};
use crate::storage;
use serde::Serialize;
use std::{fs, path::PathBuf, sync::Mutex};

#[derive(Clone, Serialize)]
pub(crate) struct Access {
    #[serde(skip)]
    manager: Manager,
    name: &'static str,
    path: String,
    state: &'static str,
}
static STATUS: Mutex<Vec<Access>> = Mutex::new(Vec::new());
fn target(m: Manager) -> Result<(&'static str, PathBuf), String> {
    let home = storage::home().map_err(|e| e.to_string())?;
    let result = match m {
        Manager::Go => ("Go", super::go::directory()?),
        Manager::Uv => (
            "uv tool",
            PathBuf::from(read("uv", &["tool", "dir", "--no-cache"])?.trim()),
        ),
        Manager::Uvx => ("uvx", PathBuf::from(read("uv", &["cache", "dir"])?.trim())),
        Manager::Bunx => ("bunx", super::bunx::directory()?),
        Manager::Npx => (
            "npx",
            PathBuf::from(read("npm", &["config", "get", "cache"])?.trim()).join("_npx"),
        ),
        Manager::Cargo => (
            "Cargo",
            std::env::var_os("CARGO_INSTALL_ROOT")
                .or_else(|| std::env::var_os("CARGO_HOME"))
                .map(PathBuf::from)
                .unwrap_or_else(|| home.join(".cargo")),
        ),
        _ => return Err("invalid".into()),
    };
    if !result.1.is_absolute() {
        return Err("invalid".into());
    }
    Ok(result)
}
fn marker(m: Manager) -> Result<PathBuf, String> {
    Ok(storage::root()
        .map_err(|e| e.to_string())?
        .join(format!("disk-access/{m:?}.json")))
}
fn denied(m: Manager, file: &std::path::Path) -> Result<Option<Access>, String> {
    let bytes = match fs::read(file) {
        Ok(v) => v,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.to_string()),
    };
    let path: String = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    Ok(Some(Access {
        manager: m,
        name: match m {
            Manager::Uv => "uv tool",
            Manager::Uvx => "uvx",
            Manager::Npx => "npx",
            Manager::Bunx => "bunx",
            Manager::Cargo => "Cargo",
            Manager::Go => "Go",
            _ => return Err("invalid".into()),
        },
        path,
        state: "denied",
    }))
}
pub(crate) fn blocked(key: &str) -> bool {
    let m = match key {
        "uv" => Manager::Uv,
        "uvx" => Manager::Uvx,
        "cargo" => Manager::Cargo,
        "go" => Manager::Go,
        "npx" => Manager::Npx,
        "bunx" => Manager::Bunx,
        _ => return false,
    };
    marker(m).is_ok_and(|f| f.exists())
}
fn remember(file: &std::path::Path, row: &Access) -> std::io::Result<()> {
    if row.state == "denied" {
        storage::write(file, &row.path)
    } else {
        match fs::remove_file(file) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            r => r,
        }
    }
}
fn folder_state(manager: Manager, path: &std::path::Path) -> Result<&'static str, String> {
    let state = match fs::read_dir(path) {
        Ok(_) => "accessible",
        Err(e)
            if e.kind() == std::io::ErrorKind::NotFound
                && manager == Manager::Go
                && path.ends_with("bin")
                && path.parent().is_some_and(std::path::Path::is_dir) =>
        {
            "noTools"
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => "absent",
        Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => "denied",
        Err(e) => return Err(e.to_string()),
    };
    Ok(state)
}
fn probe(m: Manager, recheck: bool) -> Result<Access, String> {
    let file = marker(m)?;
    if !recheck && let Some(row) = denied(m, &file)? {
        return Ok(row);
    }
    let (name, path) = match target(m) {
        Err(e) if e == "diskDenied" && m == Manager::Bunx => {
            let row = Access {
                manager: m,
                name: "bunx",
                path: String::new(),
                state: "denied",
            };
            remember(&file, &row).map_err(|e| e.to_string())?;
            return Ok(row);
        }
        other => other?,
    };
    let state = folder_state(m, &path)?;
    let row = Access {
        manager: m,
        name,
        path: path.display().to_string(),
        state,
    };
    if recheck || row.state == "denied" {
        remember(&file, &row).map_err(|e| e.to_string())?;
    }
    let mut status = STATUS.lock().map_err(|_| "busy")?;
    status.retain(|v| v.name != name);
    status.push(row.clone());
    Ok(row)
}
pub(super) fn directory(m: Manager) -> Result<PathBuf, String> {
    let access = probe(m, false)?;
    if access.state == "denied" {
        return Err("diskDenied".into());
    }
    Ok(access.path.into())
}
#[tauri::command]
pub(crate) async fn disk_access(
    recheck: bool,
    enabled: Vec<String>,
) -> Result<Vec<Access>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let active = |m| {
            enabled.iter().any(|key| {
                key == match m {
                    Manager::Uv | Manager::Uvx => "uv",
                    Manager::Npx => "npm",
                    Manager::Bunx => "bun",
                    Manager::Cargo => "cargo",
                    Manager::Go => "go",
                    _ => "",
                }
            })
        };
        let home = storage::home().map_err(|e| e.to_string())?;
        let mut result = Vec::new();
        for m in [
            Manager::Uv,
            Manager::Uvx,
            Manager::Npx,
            Manager::Bunx,
            Manager::Cargo,
            Manager::Go,
        ] {
            if !active(m) {
                continue;
            }
            let row = if recheck {
                match probe(m, true) {
                    Ok(row) => Some(row),
                    Err(e) if e.starts_with("CLI:") => None,
                    Err(e) => return Err(e),
                }
            } else {
                denied(m, &marker(m)?)?.or_else(|| {
                    STATUS
                        .lock()
                        .ok()?
                        .iter()
                        .find(|row| row.manager == m)
                        .cloned()
                })
            };
            if let Some(mut row) = row {
                // Compact only the UI copy. Inventory and access markers need absolute paths.
                if let Ok(relative) = std::path::Path::new(&row.path).strip_prefix(&home) {
                    row.path = PathBuf::from("~").join(relative).display().to_string();
                }
                result.push(row);
            }
        }
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) async fn disk_settings() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let status = std::process::Command::new("/usr/bin/open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders")
            .status()
            .map_err(|e| e.to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err(status.to_string())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn missing_go_bin_is_distinct_from_missing_workspace() {
        let root = std::env::temp_dir().join(format!("octodeck-go-{}", std::process::id()));
        let bin = root.join("bin");
        assert_eq!(folder_state(Manager::Go, &bin).unwrap(), "absent");
        fs::create_dir(&root).unwrap();
        let go = folder_state(Manager::Go, &bin).unwrap();
        let other = folder_state(Manager::Cargo, &bin).unwrap();
        fs::remove_dir(&root).unwrap();
        assert_eq!(go, "noTools");
        assert_eq!(other, "absent");
    }
    #[test]
    fn refusal_survives_restart_until_retry() {
        let file = std::env::temp_dir().join(format!("atlas-access-{}.json", std::process::id()));
        let mut row = Access {
            manager: Manager::Cargo,
            name: "Cargo",
            path: "/Volumes/mock/cache".into(),
            state: "denied",
        };
        remember(&file, &row).unwrap();
        assert_eq!(
            denied(Manager::Cargo, &file).unwrap().unwrap().path,
            row.path
        );
        row.state = "absent";
        remember(&file, &row).unwrap();
        assert!(denied(Manager::Cargo, &file).unwrap().is_none());
    }
}
