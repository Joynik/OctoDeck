use super::{Manager, read};
use crate::storage;
use serde::Serialize;
use std::{fs, path::PathBuf, sync::Mutex};

#[derive(Clone, Serialize)]
pub(crate) struct Access {
    name: &'static str,
    path: String,
    state: &'static str,
}
static STATUS: Mutex<Vec<Access>> = Mutex::new(Vec::new());
fn target(m: Manager) -> Result<(&'static str, PathBuf), String> {
    let home = storage::home().map_err(|e| e.to_string())?;
    let result = match m {
        Manager::Uv => (
            "uv tool",
            PathBuf::from(read("uv", &["tool", "dir", "--no-cache"])?.trim()),
        ),
        Manager::Uvx => ("uvx", PathBuf::from(read("uv", &["cache", "dir"])?.trim())),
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
pub(crate) async fn disk_access(recheck: bool) -> Result<Vec<Access>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if recheck {
            for m in [Manager::Uv, Manager::Uvx, Manager::Npx, Manager::Cargo] {
                if let Err(e) = probe(m)
                    && !e.starts_with("CLI:")
                {
                    return Err(e);
                }
            }
        }
        STATUS.lock().map(|v| v.clone()).map_err(|_| "busy".into())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) fn disk_settings() -> Result<(), String> {
    let status = std::process::Command::new("/usr/bin/open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders")
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(status.to_string())
    }
}
