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
fn probe(m: Manager) -> Result<Access, String> {
    let (name, path) = target(m)?;
    let state = match fs::read_dir(&path) {
        Ok(_) => "accessible",
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => "absent",
        Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => "denied",
        Err(e) => return Err(e.to_string()),
    };
    let row = Access {
        manager: m,
        name,
        path: path.display().to_string(),
        state,
    };
    let mut status = STATUS.lock().map_err(|_| "busy")?;
    status.retain(|v| v.name != name);
    status.push(row.clone());
    Ok(row)
}
pub(super) fn directory(m: Manager) -> Result<PathBuf, String> {
    let access = probe(m)?;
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
        if recheck {
            for m in [
                Manager::Uv,
                Manager::Uvx,
                Manager::Npx,
                Manager::Bunx,
                Manager::Cargo,
                Manager::Go,
            ] {
                if active(m)
                    && let Err(e) = probe(m)
                    && !e.starts_with("CLI:")
                {
                    return Err(e);
                }
            }
        }
        STATUS
            .lock()
            .map(|rows| {
                rows.iter()
                    .filter(|row| active(row.manager))
                    .cloned()
                    .collect()
            })
            .map_err(|_| "busy".into())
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
