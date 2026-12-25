use std::{
    fs::{self, DirBuilder, OpenOptions},
    io::{self, Write},
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::Path,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Copy, serde::Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Event {
    Page,
    Inventory,
    LoadError,
    RenderError,
    PromiseError,
    Issue,
    Done,
    Failed,
}
static LOCK: Mutex<()> = Mutex::new(());
fn append(dir: &Path, event: Event, values: [u64; 3], limit: u64) -> io::Result<()> {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let file = match event {
        Event::Page | Event::Inventory => "application",
        Event::Done | Event::Failed => "operations",
        _ => "errors",
    };
    DirBuilder::new().recursive(true).mode(0o700).create(dir)?;
    if dir.is_symlink() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let path = dir.join(format!("{file}.log"));
    if path
        .symlink_metadata()
        .is_ok_and(|m| m.is_file() && m.len() >= limit)
    {
        fs::rename(&path, path.with_extension("log.1"))?;
    }
    let mut out = OpenOptions::new()
        .append(true)
        .create(true)
        .mode(0o600)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)?;
    if !out.metadata()?.is_file() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    writeln!(out, "{now} {event:?} {values:?}")
}
pub(crate) fn record(event: Event, values: [u64; 3]) {
    if !cfg!(test)
        && let Ok(root) = crate::storage::root()
    {
        let _ = append(&root.join("logs"), event, values, 1024 * 1024);
    }
}
#[tauri::command]
pub(crate) async fn diagnostic(event: Event, values: [u64; 3]) {
    let _ = tauri::async_runtime::spawn_blocking(move || record(event, values)).await;
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn private_rotating_logs() {
        let dir = std::env::temp_dir().join(format!("toolatlas-log-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        append(&dir, Event::Issue, [1, 2, 3], 1).unwrap();
        append(&dir, Event::RenderError, [4, 5, 6], 1).unwrap();
        assert!(
            fs::read_to_string(dir.join("errors.log.1"))
                .unwrap()
                .contains("Issue")
        );
        assert!(
            fs::read_to_string(dir.join("errors.log"))
                .unwrap()
                .contains("RenderError")
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
