use serde::Serialize;
use serde_json::Value;
use std::{
    fs::{self, DirBuilder, OpenOptions},
    io::{self, Write},
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};

pub(crate) fn home() -> io::Result<PathBuf> {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or_else(|| io::Error::other("HOME unavailable"))
}

pub(crate) fn root() -> io::Result<PathBuf> {
    Ok(home()?.join(".config/octodeck"))
}

pub(crate) fn legacy() -> io::Result<PathBuf> {
    Ok(home()?.join("Library/Application Support/com.kira.toolatlas"))
}

fn read(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

pub(crate) fn write(path: &Path, data: &impl Serialize) -> io::Result<()> {
    static SERIAL: AtomicU64 = AtomicU64::new(0);
    let dir = path
        .parent()
        .ok_or_else(|| io::Error::other("missing parent"))?;
    DirBuilder::new().mode(0o700).recursive(true).create(dir)?;
    let temp = dir.join(format!(
        ".writing-{}-{}",
        std::process::id(),
        SERIAL.fetch_add(1, Ordering::Relaxed)
    ));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&temp)?;
    let result = (|| {
        file.write_all(&serde_json::to_vec_pretty(data)?)?;
        file.write_all(b"\n")?;
        file.sync_all()?;
        fs::rename(&temp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(temp);
    }
    result
}

// Import only durable local state. The original installation stays usable.
pub(crate) fn import_security(dir: &Path) -> io::Result<()> {
    let target = dir.join("security.json");
    if !target.try_exists()?
        && !dir.join("settings.json").try_exists()?
        && let Some(parent) = dir.parent()
        && let Some(bytes) = read(&parent.join("toolatlas/security.json"))?
    {
        write(&target, &settings_object(&bytes)?)?;
    }
    Ok(())
}
fn import_previous(dir: &Path) -> io::Result<()> {
    let Some(parent) = dir.parent() else {
        return Ok(());
    };
    let old = parent.join("toolatlas");
    if dir.join("settings.json").try_exists()?
        || dir.join("settings.previous.json").try_exists()?
        || !old.join("settings.json").try_exists()?
    {
        return Ok(());
    }
    let settings = settings_object(&fs::read(old.join("settings.json"))?)?;
    for name in [
        "local-paths.json",
        "logs/operations.json",
        "disk-access/Cargo.json",
        "disk-access/Go.json",
        "disk-access/Uv.json",
        "disk-access/Uvx.json",
        "disk-access/Npx.json",
        "disk-access/Bunx.json",
    ] {
        let target = dir.join(name);
        if !target.try_exists()?
            && let Some(bytes) = read(&old.join(name))?
        {
            write(&target, &serde_json::from_slice::<Value>(&bytes)?)?;
        }
    }
    write(&dir.join("settings.json"), &settings)
}
fn initialize(dir: &Path, previous: &Path, initial: Value) -> io::Result<Value> {
    import_previous(dir)?;
    let path = dir.join("settings.json");
    let settings = if let Some(data) = read(&path)? {
        serde_json::from_slice(&data)?
    } else {
        if dir.join("settings.previous.json").try_exists()? {
            return Err(io::Error::other("Missing settings.json"));
        }
        if !initial.is_object() {
            return Err(io::Error::other("Cannot migrate previous settings"));
        }
        write(&path, &initial)?;
        initial
    };
    if let Err(e) = migrate_log(dir, previous) {
        eprintln!("journal migration: {e}");
    }
    Ok(settings)
}

fn migrate_log(dir: &Path, previous: &Path) -> io::Result<()> {
    let log = dir.join("logs/operations.json");
    if !log.try_exists()?
        && let Some(data) = read(&previous.join("operations.json"))?
    {
        let entries: Vec<crate::brew::journal::Entry> = serde_json::from_slice(&data)?;
        write(&log, &entries)?;
    }
    Ok(())
}

async fn on_disk<T: Send + 'static>(
    task: impl FnOnce() -> io::Result<T> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn preferences(initial: Value) -> Result<Value, String> {
    on_disk(move || initialize(&root()?, &legacy()?, initial)).await
}

// Apply policy only after the frontend validates the complete settings schema.
#[tauri::command]
pub(crate) fn configure_preferences(settings: Value) {
    crate::brew::journal::configure(&settings);
    crate::github::configure(&settings);
}

fn settings_object(bytes: &[u8]) -> io::Result<Value> {
    let value: Value = serde_json::from_slice(bytes)?;
    if !value.is_object() {
        return Err(io::Error::other("Expected settings object"));
    }
    Ok(value)
}

fn backup(dir: &Path) -> io::Result<Value> {
    settings_object(&fs::read(dir.join("settings.previous.json"))?)
}

fn save_settings(dir: &Path, next: &Value) -> io::Result<()> {
    if !next.is_object() {
        return Err(io::Error::other("Invalid settings"));
    }
    let path = dir.join("settings.json");
    let previous = settings_object(&fs::read(&path)?)?;
    if &previous != next {
        write(&dir.join("settings.previous.json"), &previous)?;
        write(&path, next)?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn previous_settings() -> Result<Value, String> {
    on_disk(|| backup(&root()?)).await
}

#[tauri::command]
pub(crate) async fn persist(settings: Value) -> Result<(), String> {
    on_disk(move || {
        save_settings(&root()?, &settings)?;
        configure_preferences(settings);
        Ok(())
    })
    .await
}

#[tauri::command]
pub(crate) async fn snapshot() -> Option<Value> {
    on_disk(|| {
        let data = fs::read(root()?.join("cache/inventory.json"))?;
        Ok(serde_json::from_slice(&data)?)
    })
    .await
    .ok()
}

#[tauri::command]
pub(crate) async fn export_data(data: Value) -> Result<String, String> {
    on_disk(move || {
        let bytes = serde_json::to_vec_pretty(&data)?;
        if bytes.len() > 8 * 1024 * 1024 || !data.is_object() {
            return Err(io::Error::other("OctoDeck JSON"));
        }
        let dir = home()?.join("Downloads");
        for n in 0..1000 {
            let path = dir.join(format!("OctoDeck-{n}.json"));
            match OpenOptions::new()
                .create_new(true)
                .write(true)
                .mode(0o600)
                .open(&path)
            {
                Ok(mut f) => {
                    if let Err(e) = f.write_all(&bytes).and_then(|()| f.sync_all()) {
                        let _ = fs::remove_file(&path);
                        return Err(e);
                    }
                    return Ok(path.display().to_string());
                }
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e),
            }
        }
        Err(io::Error::other("Downloads"))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn imports_launch_guard_before_preferences() {
        let base = std::env::temp_dir().join(format!("octodeck-auth-{}", std::process::id()));
        let old = base.join("toolatlas/security.json");
        let dir = base.join("octodeck");
        write(&old, &serde_json::json!({"launch":true})).unwrap();
        import_security(&dir).unwrap();
        write(&old, &serde_json::json!({"launch":false})).unwrap();
        import_security(&dir).unwrap();
        assert_eq!(
            settings_object(&fs::read(dir.join("security.json")).unwrap()).unwrap()["launch"],
            true
        );
        fs::remove_dir_all(base).unwrap();
    }
    #[test]
    fn imports_once_and_preserves_source() {
        let base = std::env::temp_dir().join(format!("octodeck-import-{}", std::process::id()));
        let old = base.join("toolatlas");
        let dir = base.join("octodeck");
        let input = serde_json::json!({"language":1});
        write(&old.join("settings.json"), &input).unwrap();
        write(&old.join("local-paths.json"), &input).unwrap();
        import_previous(&dir).unwrap();
        assert_eq!(
            fs::read(dir.join("local-paths.json")).unwrap(),
            fs::read(old.join("local-paths.json")).unwrap()
        );
        write(&old.join("settings.json"), &serde_json::json!({})).unwrap();
        import_previous(&dir).unwrap();
        assert_eq!(
            settings_object(&fs::read(dir.join("settings.json")).unwrap()).unwrap(),
            input
        );
        fs::remove_dir_all(base).unwrap();
    }
    #[test]
    fn keeps_last_good_preferences_and_preserves_corrupt_input() {
        let dir = std::env::temp_dir().join(format!("atlas-recovery-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("settings.json");
        let previous = json!({"theme":1,"future":{"enabled":true}});
        write(&path, &previous).unwrap();
        save_settings(&dir, &json!({"theme":2})).unwrap();
        assert_eq!(backup(&dir).unwrap(), previous);
        fs::write(&path, b"{broken").unwrap();
        assert!(save_settings(&dir, &json!({})).is_err());
        assert_eq!(backup(&dir).unwrap(), previous);
        assert_eq!(fs::read(&path).unwrap(), b"{broken");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn migrate_once_and_respect_restored_files() {
        let tmp = std::env::temp_dir().join(format!("atlas-settings-{}", std::process::id()));
        fs::create_dir(&tmp).unwrap();
        let dir = tmp.join("octodeck");
        let old = tmp.join("legacy");
        let entries = json!([{"id":1,"time":23,"command":"brew info","state":"done"}]);
        write(&old.join("operations.json"), &entries).unwrap();
        let initial = json!({"favorites":["true:demo"],"following":["org/demo"]});
        assert_eq!(initialize(&dir, &old, initial.clone()).unwrap(), initial);
        let log = dir.join("logs/operations.json");
        assert_eq!(
            serde_json::from_slice::<Value>(&fs::read(&log).unwrap()).unwrap(),
            entries
        );
        write(&log, &json!([])).unwrap();
        let file = dir.join("settings.json");
        let restored = json!({"theme":2});
        write(&file, &restored).unwrap();
        assert_eq!(initialize(&dir, &old, initial.clone()).unwrap(), restored);
        assert_eq!(fs::read_to_string(log).unwrap().trim(), "[]");
        fs::write(&file, "broken").unwrap();
        assert!(initialize(&dir, &old, initial).is_err());
        assert_eq!(fs::read_to_string(file).unwrap(), "broken");
        fs::remove_dir_all(tmp).unwrap();
    }
}
