use super::*;
use std::{
    fs,
    io::{Read, Seek, SeekFrom},
    path::PathBuf,
};

fn details() -> Result<Vec<Value>, String> {
    let text = run(&["services", "info", "--all", "--json"], &mut String::new())?;
    let mut rows: Vec<Value> = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    for row in &mut rows {
        let fields = row.as_object_mut().ok_or("format")?;
        fields.retain(|name, _| {
            matches!(
                name.as_str(),
                "name" | "status" | "user" | "file" | "exit_code" | "log_path" | "error_log_path"
            )
        });
    }
    Ok(rows)
}
pub(super) fn list() -> Result<String, String> {
    details()
        .and_then(|rows| serde_json::to_string(&rows).map_err(|e| e.to_string()))
        .or_else(|_| run(&["services", "list", "--json"], &mut String::new()))
}
fn allowed(path: &Path, roots: &[PathBuf]) -> bool {
    path.is_absolute()
        && path
            .components()
            .all(|c| c != std::path::Component::ParentDir)
        && roots.iter().any(|dir| path.starts_with(dir))
}
fn service_roots(home: &Path, prefix: &Path, plist: bool) -> Vec<PathBuf> {
    let mut roots = if plist {
        vec![
            home.join("Library/LaunchAgents"),
            "/Library/LaunchDaemons".into(),
            "/opt/homebrew/Cellar".into(),
        ]
    } else {
        vec![
            home.join("Library/Logs"),
            "/opt/homebrew/var/log".into(),
            "/usr/local/var/log".into(),
            "/private/var/log".into(),
        ]
    };

    // Resolve the prefix, never a log-directory symlink pointing outside it.
    if let Ok(base) = prefix.canonicalize()
        && base.parent().is_some()
    {
        roots.push(base.join(if plist { "Cellar" } else { "var/log" }));
    }
    roots
}
fn tail(path: &Path) -> std::io::Result<String> {
    let mut file = fs::File::open(path)?;
    let offset = file.metadata()?.len().saturating_sub(32768);
    file.seek(SeekFrom::Start(offset))?;
    let mut bytes = Vec::new();
    file.take(32768).read_to_end(&mut bytes)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}
#[tauri::command]
pub(crate) async fn service_file(
    name: String,
    field: String,
    reveal: bool,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let plist = field == "file";
        if !(matches!(field.as_str(), "log_path" | "error_log_path") || plist && reveal) {
            return Err("invalid".into());
        }
        let row = details()?
            .into_iter()
            .find(|row| row["name"] == name)
            .ok_or("stale")?;
        let path = Path::new(row[field].as_str().ok_or("missing")?);
        let home = crate::storage::home().map_err(|e| e.to_string())?;
        let roots = service_roots(&home, &crate::local_paths::brew_prefix(), plist);
        let canonical = path.canonicalize().map_err(|e| e.to_string())?;
        if !allowed(&canonical, &roots) || !canonical.is_file() {
            return Err("diskDenied".into());
        }
        if reveal {
            let status = Command::new("/usr/bin/open")
                .arg("-R")
                .arg(canonical)
                .status()
                .map_err(|e| e.to_string())?;
            return if status.success() {
                Ok(String::new())
            } else {
                Err("missing".into())
            };
        }
        tail(&canonical).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn configured_prefix_grants_only_its_service_directories() {
        let prefix = std::env::temp_dir().canonicalize().unwrap();
        let home = Path::new("/Users/example");
        let logs = service_roots(home, &prefix, false);
        let plists = service_roots(home, &prefix, true);
        assert!(allowed(&prefix.join("var/log/db.log"), &logs));
        assert!(!allowed(&prefix.join("var/logs/db.log"), &logs));
        assert!(!allowed(&prefix.join("Cellar/db/file.plist"), &logs));
        assert!(allowed(&prefix.join("Cellar/db/file.plist"), &plists));
        assert!(!allowed(&prefix.join("var/log/db.log"), &plists));
    }
    #[test]
    fn restrict_log_sources_and_bound_output() {
        let roots = [PathBuf::from("/opt/homebrew/var/log")];
        assert!(allowed(Path::new("/opt/homebrew/var/log/db.log"), &roots));
        for path in [
            "/opt/homebrew/var/log/../db",
            "/opt/homebrew/var/logs/file",
            "/Users/other/.ssh/id",
        ] {
            assert!(!allowed(Path::new(path), &roots));
        }
        let file = std::env::temp_dir().join(format!("ta-log-{}", std::process::id()));
        fs::write(&file, format!("{}end", "x".repeat(50000))).unwrap();
        let log = tail(&file).unwrap();
        assert_eq!(log.len(), 32768);
        assert!(log.ends_with("end"));
        fs::remove_file(file).unwrap();
    }
}
