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
pub(crate) async fn activity(
    live_only: Option<bool>,
    tail_only: Option<bool>,
) -> Result<Activity, String> {
    tauri::async_runtime::spawn_blocking(move || {
        read_activity(live_only.unwrap_or(false), tail_only.unwrap_or(false))
    })
    .await
    .map_err(|e| e.to_string())
}

fn read_activity(live_only: bool, tail_only: bool) -> Activity {
    let log = LOG.lock().unwrap_or_else(|e| e.into_inner());
    (
        if live_only {
            vec![]
        } else {
            log.records.iter().cloned().collect()
        },
        log.active.clone(),
        if tail_only {
            log.live.back().cloned().into_iter().collect()
        } else {
            log.live.iter().cloned().collect()
        },
        log.progress,
    )
}
// The tools inspector reads only the current request. Never persist terminal output.
#[derive(Default)]
struct Transcript {
    id: String,
    lines: Vec<String>,
    bytes: usize,
}
static TRANSCRIPT: LazyLock<Mutex<Transcript>> =
    LazyLock::new(|| Mutex::new(Transcript::default()));
thread_local! {static RECORDING:std::cell::Cell<bool>=const {std::cell::Cell::new(false)};}
pub(super) struct Recording;
impl Recording {
    pub(super) fn start(id: String) -> Self {
        *TRANSCRIPT.lock().unwrap_or_else(|e| e.into_inner()) = Transcript {
            id,
            ..Transcript::default()
        };
        RECORDING.set(true);
        Self
    }
}
impl Drop for Recording {
    fn drop(&mut self) {
        RECORDING.set(false);
    }
}
fn append(line: String) {
    let mut log = TRANSCRIPT.lock().unwrap_or_else(|e| e.into_inner());
    if log.bytes < 8 * 1024 * 1024 && log.lines.len() < 50000 {
        log.bytes += line.len() + 1;
        log.lines.push(line);
        if log.bytes >= 8 * 1024 * 1024 || log.lines.len() == 50000 {
            log.lines.push("… [output limit]".into());
        }
    }
}
#[tauri::command]
pub(crate) async fn tool_output(id: String, offset: usize) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || transcript(&id, offset))
        .await
        .map_err(|e| e.to_string())
}
fn transcript(id: &str, offset: usize) -> Vec<String> {
    let log = TRANSCRIPT.lock().unwrap_or_else(|e| e.into_inner());
    if log.id != id {
        return vec![];
    }
    log.lines.get(offset..).unwrap_or_default().to_vec()
}

const LOG_LIMIT: usize = 8 * 1024 * 1024;
const DATA_LIMIT: usize = 64 * 1024 * 1024;
fn capture(stream: impl Read, live: Option<bool>, limit: usize) -> std::io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let mut reader = BufReader::new(stream);
    while bytes.len() < limit {
        let offset = bytes.len();
        let remaining = limit - offset;
        if reader
            .by_ref()
            .take(remaining as u64)
            .read_until(b'\n', &mut bytes)?
            == 0
        {
            return Ok(bytes);
        }
        if let Some(recording) = live {
            let line = String::from_utf8_lossy(&bytes[offset..]);
            if recording {
                append(line.trim_end_matches(['\n', '\r']).to_owned());
            }
            {
                let mut log = LOG.lock().unwrap_or_else(|e| e.into_inner());
                log.live.push_back(line.trim().chars().take(600).collect());
                if log.live.len() > 100 {
                    log.live.pop_front();
                }
            }
        }
    }
    // Keep draining both pipes so the child cannot block on a full pipe.
    if std::io::copy(&mut reader, &mut std::io::sink())? > 0 {
        if live.is_none() {
            return Err(std::io::Error::other("Command response exceeds size limit"));
        }
        bytes.extend_from_slice(b"\n... [output limit]\n");
    }
    Ok(bytes)
}
fn pipe(
    input: impl Read + Send + 'static,
    live: Option<bool>,
    limit: usize,
) -> std::sync::mpsc::Receiver<std::io::Result<Vec<u8>>> {
    let (sender, receiver) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = sender.send(capture(input, live, limit));
    });
    receiver
}
fn collect(
    command: &mut Command,
    live: Option<bool>,
    timeout: std::time::Duration,
) -> std::io::Result<std::process::Output> {
    use std::{
        io::Error,
        time::{Duration, Instant},
    };
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let stdout = pipe(
        child.stdout.take().ok_or_else(|| Error::other("stdout"))?,
        live,
        if live.is_some() {
            LOG_LIMIT
        } else {
            DATA_LIMIT
        },
    );
    let stderr = pipe(
        child.stderr.take().ok_or_else(|| Error::other("stderr"))?,
        live,
        LOG_LIMIT,
    );
    let deadline = Instant::now() + timeout;
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(Error::new(
                std::io::ErrorKind::TimedOut,
                format!("Command timeout ({} s)", timeout.as_secs()),
            ));
        }
        std::thread::sleep(Duration::from_millis(25));
    };
    let drain_until = Instant::now() + Duration::from_secs(5);
    let read = |rx: std::sync::mpsc::Receiver<std::io::Result<Vec<u8>>>| {
        rx.recv_timeout(drain_until.saturating_duration_since(Instant::now()))
            .map_err(Error::other)?
    };
    Ok(std::process::Output {
        status,
        stdout: read(stdout)?,
        stderr: read(stderr)?,
    })
}
pub(crate) fn query(command: &mut Command, seconds: u64) -> std::io::Result<std::process::Output> {
    collect(command, None, std::time::Duration::from_secs(seconds))
}
fn stream(command: &mut Command) -> std::io::Result<std::process::Output> {
    collect(
        command,
        Some(RECORDING.get()),
        std::time::Duration::from_secs(3600),
    )
}
pub(super) fn execute(
    command: &mut Command,
    args: &[&str],
) -> std::io::Result<std::process::Output> {
    if RECORDING.get() {
        append(format!("$ brew {}", args.join(" ")));
        if args.contains(&"--dry-run") || args == ["tap"] {
            return stream(command);
        }
    }
    if matches!(
        args.first(),
        Some(&("tap-info" | "outdated" | "info" | "formulae" | "casks" | "--version" | "--cache"))
    ) || args == ["tap"]
        || args == ["services", "list", "--json"]
        || args.contains(&"--dry-run")
    {
        return query(command, 120);
    }
    tracked(command, format!("brew {}", args.join(" ")))
}
pub(crate) fn tracked(
    command: &mut Command,
    display: String,
) -> std::io::Result<std::process::Output> {
    tracked_checked(command, display, |_| Ok(()))
}

pub(crate) fn tracked_checked(
    command: &mut Command,
    display: String,
    validate: impl FnOnce(&std::process::Output) -> std::io::Result<()>,
) -> std::io::Result<std::process::Output> {
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    let id = time * 1000 + SERIAL.fetch_add(1, Ordering::Relaxed) % 1000;

    {
        let mut log = LOG.lock().unwrap_or_else(|e| e.into_inner());
        if log.active.is_some() {
            return Err(std::io::Error::other("busy"));
        }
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
    let result = stream(command).and_then(|out| {
        if out.status.success() {
            validate(&out)?;
        }
        Ok(out)
    });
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
// The window event loop must not wait for the journal to flush to disk.
pub(crate) fn prevent_close() -> bool {
    LazyLock::get(&LOG).is_some_and(|journal| match journal.try_lock() {
        Ok(log) => log.active.is_some() || log.progress.is_some(),
        Err(_) => true,
    })
}

pub(crate) fn active() -> bool {
    LOG.lock()
        .is_ok_and(|l| l.active.is_some() || l.progress.is_some())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_output_drains_and_rejects_partial_data() {
        let input = vec![b'x'; 65536];
        let mut reader = &input[..];
        let bytes = capture(&mut reader, Some(false), 128).unwrap();
        assert!(reader.is_empty());
        assert!(bytes.len() < 160 && bytes.ends_with(b"[output limit]\n"));
        assert!(capture(&input[..], None, 128).is_err());
        assert_eq!(capture(&input[..128], None, 128).unwrap().len(), 128);
    }
    #[test]
    fn stalled_read_times_out() {
        let err = collect(
            Command::new("/bin/sleep").arg("5"),
            None,
            std::time::Duration::from_millis(50),
        )
        .unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::TimedOut);
    }
    #[test]
    fn console_keeps_lines_and_scopes_offsets_to_the_operation() {
        let _recording = Recording::start("demo".into());
        let bytes = b"first\n  second\nlast";
        assert_eq!(capture(&bytes[..], Some(true), LOG_LIMIT).unwrap(), bytes);
        assert_eq!(transcript("demo", 1), ["  second", "last"]);
        assert!(transcript("old", 0).is_empty());
        assert!(transcript("demo", 9).is_empty());
    }
}
