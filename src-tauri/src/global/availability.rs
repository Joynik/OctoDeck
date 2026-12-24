use super::{android, journal, ollama, program, python, storage};
use std::{
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::Duration,
};

pub(crate) fn executable(path: &Path) -> bool {
    path.metadata()
        .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

pub(super) fn app() -> Option<PathBuf> {
    let system = PathBuf::from("/Applications/Ollama.app");
    std::iter::once(system)
        .chain(
            storage::home()
                .ok()
                .map(|p| p.join("Applications/Ollama.app")),
        )
        .find(|p| p.join("Contents/Info.plist").is_file())
}

pub(super) fn server_version() -> Option<String> {
    let out = journal::query(&mut ollama::request("version"), 2).ok()?;
    if !out.status.success() {
        return None;
    }
    let json: serde_json::Value = serde_json::from_slice(&out.stdout).ok()?;
    Some(json["version"].as_str()?.to_owned())
}

fn running() -> bool {
    server_version().is_some()
}

#[derive(serde::Serialize)]
pub(crate) struct Status {
    partial: bool,
    pub(crate) installed: Vec<&'static str>,
    running: bool,
    #[serde(rename = "invalidPaths")]
    invalid_paths: Vec<String>,
}
pub(crate) fn detect() -> Status {
    scan(None)
}

fn scan(startup: Option<&[String]>) -> Status {
    // Only run external probes for visible sections until Settings opens.
    let needed = |name: &str| startup.is_none_or(|keys| keys.iter().any(|key| key == name));
    let mut installed = vec![];
    let (live, pip) = if needed("ollama") && needed("pip") {
        std::thread::scope(|scope| {
            let probe = scope.spawn(running);
            let pip = python::installed();
            (probe.join().unwrap_or(false), pip)
        })
    } else {
        (
            needed("ollama") && running(),
            needed("pip") && python::installed(),
        )
    };
    for name in [
        "cargo", "rustup", "go", "dart", "pipx", "npm", "pnpm", "mise", "mas", "uv", "bun",
    ] {
        if program(name).is_ok() {
            installed.push(name);
        }
    }
    for (name, found) in [
        (
            "brew",
            crate::local_paths::brew().is_ok_and(|path| executable(&path)),
        ),
        ("pip", pip),
        ("uvx", installed.contains(&"uv") && program("uvx").is_ok()),
        ("bunx", installed.contains(&"bun")),
        ("npx", installed.contains(&"npm") && program("npx").is_ok()),
        ("skills", program("npx").is_ok()),
        ("android", android::program().is_ok()),
        (
            "ollama",
            live || app().is_some() || program("ollama").is_ok(),
        ),
    ] {
        if found {
            installed.push(name);
        }
    }
    Status {
        partial: startup.is_some(),
        installed,
        running: live,
        invalid_paths: crate::local_paths::invalid_managers(),
    }
}

#[tauri::command]
pub(crate) async fn manager_status(startup: Option<Vec<String>>) -> Result<Status, String> {
    tauri::async_runtime::spawn_blocking(move || scan(startup.as_deref()))
        .await
        .map_err(|e| e.to_string())
}

fn launch() -> Result<(), String> {
    if running() {
        return Ok(());
    }
    if let Some(path) = app() {
        let out = journal::query(Command::new("/usr/bin/open").arg("-g").arg(path), 10)
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err("ollamaOffline".into());
        }
    } else {
        let mut child = program("ollama")?
            .arg("serve")
            .env("OLLAMA_HOST", "127.0.0.1:11434")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| e.to_string())?;
        std::thread::spawn(move || {
            let _ = child.wait();
        });
    }
    for _ in 0..30 {
        std::thread::sleep(Duration::from_millis(400));
        if running() {
            return Ok(());
        }
    }
    Err("ollamaOffline".into())
}

#[tauri::command]
pub(crate) async fn start_ollama() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(launch)
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_executable_files_count() {
        assert!(executable(Path::new("/usr/bin/curl")));
        assert!(!executable(Path::new("/usr/bin")));
        assert!(!executable(Path::new("Cargo.toml")));
        assert!(!executable(Path::new("/missing/toolatlas-test")));
    }
}
