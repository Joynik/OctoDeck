use super::*;
use std::{
    collections::VecDeque,
    fs,
    io::{BufRead, BufReader, Read},
    process::Stdio,
    sync::{
        LazyLock,
        atomic::{AtomicU64, Ordering},
    },
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, serde::Deserialize, Serialize)]
pub(crate) struct Entry {
    id: u64,
    time: u64,
    command: String,
    state: String,
}
#[derive(Default)]
struct Journal {
    records: VecDeque<Entry>,
    live: VecDeque<String>,
    active: Option<String>,
    progress: Option<(usize, usize)>,
}
static SERIAL: AtomicU64 = AtomicU64::new(1);
fn directory() -> Option<std::path::PathBuf> {
    Some(crate::storage::root().ok()?.join("logs"))
}
static LOG: LazyLock<Mutex<Journal>> = LazyLock::new(|| {
    let mut records: VecDeque<Entry> = (!cfg!(test))
        .then(directory)
        .flatten()
        .and_then(|dir| fs::read(dir.join("operations.json")).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    for r in &mut records {
        if r.state == "running" {
            r.state = "interrupted".into()
        }
    }
    Mutex::new(Journal {
        records,
        ..Journal::default()
    })
});
impl Journal {
    fn save(&self) {
        if cfg!(test) {
            return;
        }
        if let Some(dir) = directory()
            && let Err(e) = crate::storage::write(&dir.join("operations.json"), &self.records)
        {
            eprintln!("journal: {e}")
        }
    }
}
pub(super) struct Batch;
impl Batch {
    pub(super) fn begin(total: usize) -> Self {
        LOG.lock().unwrap_or_else(|e| e.into_inner()).progress = Some((0, total));
        Self
    }
}
impl Drop for Batch {
    fn drop(&mut self) {
        LOG.lock().unwrap_or_else(|e| e.into_inner()).progress = None;
    }
}
pub(super) fn advance() {
    if let Some((index, _)) = &mut LOG.lock().unwrap_or_else(|e| e.into_inner()).progress {
        *index += 1
    }
}
type Activity = (
    Vec<Entry>,
    Option<String>,
    Vec<String>,
    Option<(usize, usize)>,
);
#[tauri::command]
pub(crate) fn activity() -> Activity {
    let log = LOG.lock().unwrap_or_else(|e| e.into_inner());
    (
        log.records.iter().cloned().collect(),
        log.active.clone(),
        log.live.iter().cloned().collect(),
        log.progress,
    )
}
fn capture(stream: impl Read, live: bool) -> std::io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut reader = BufReader::new(stream);
    loop {
        let offset = bytes.len();
        if reader.read_until(b'\n', &mut bytes)? == 0 {
            break;
        }
        if live {
            let mut log = LOG.lock().unwrap_or_else(|e| e.into_inner());
            log.live.push_back(
                String::from_utf8_lossy(&bytes[offset..])
                    .trim()
                    .chars()
                    .take(600)
                    .collect(),
            );
            if log.live.len() > 100 {
                log.live.pop_front();
            }
        }
    }
    Ok(bytes)
}
fn stream(command: &mut Command) -> std::io::Result<std::process::Output> {
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| std::io::Error::other("stdout"))?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| std::io::Error::other("stderr"))?;
    let task = std::thread::spawn(move || capture(stderr, true));
    let out = capture(stdout, true);
    let status = child.wait()?;
    let err = task.join().map_err(|_| std::io::Error::other("stderr"))??;
    Ok(std::process::Output {
        status,
        stdout: out?,
        stderr: err,
    })
}
pub(super) fn execute(
    command: &mut Command,
    args: &[&str],
) -> std::io::Result<std::process::Output> {
    if matches!(
        args.first(),
        Some(&("tap-info" | "info" | "formulae" | "casks" | "--version" | "--cache"))
    ) || args == ["tap"]
        || args == ["services", "list", "--json"]
        || args.contains(&"--dry-run")
    {
        return command.output();
    }
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let id = time * 1000 + SERIAL.fetch_add(1, Ordering::Relaxed) % 1000;
    let display = format!("brew {}", args.join(" "));
    {
        let mut log = LOG.lock().unwrap_or_else(|e| e.into_inner());
        log.active = Some(display.clone());
        log.live.clear();
        log.records.push_front(Entry {
            id,
            time,
            command: display,
            state: "running".into(),
        });
        log.records.truncate(250);
        log.save()
    }
    let result = stream(command);
    let mut log = LOG.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(row) = log.records.iter_mut().find(|r| r.id == id) {
        row.state = if result.as_ref().is_ok_and(|o| o.status.success()) {
            "done"
        } else {
            "failed"
        }
        .into();
    }
    log.active = None;
    log.save();
    result
}
pub(crate) fn active() -> bool {
    LOG.lock()
        .is_ok_and(|l| l.active.is_some() || l.progress.is_some())
}
