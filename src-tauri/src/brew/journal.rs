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
    #[serde(default, skip_serializing_if = "String::is_empty")]
    manager: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    operation: String,
    #[serde(
        default,
        rename = "packageId",
        skip_serializing_if = "String::is_empty"
    )]
    package_id: String,
    state: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    duration_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    exit_code: Option<i32>,
}
#[derive(Default)]
struct Journal {
    records: VecDeque<Entry>,
    live: VecDeque<String>,
    active: Option<String>,
    progress: Option<(usize, usize)>,
}
fn retain_history(records: &mut VecDeque<Entry>, now: u64, limit: usize, days: u64) {
    let mut kept = 0;
    records.retain(|r| {
        if r.state == "running" {
            return true;
        }
        if kept >= limit || (days > 0 && now.saturating_sub(r.time) > days * 86_400_000) {
            return false;
        }
        kept += 1;
        true
    });
}
static POLICY: Mutex<(usize, u64)> = Mutex::new((100, 0));
pub(crate) fn configure(settings: &Value) {
    let limit = settings["historyLimit"]
        .as_u64()
        .filter(|v| matches!(v, 50 | 100 | 250 | 500 | 1000))
        .unwrap_or(100);
    let days = settings["historyDays"]
        .as_u64()
        .filter(|v| matches!(v, 0 | 30 | 90 | 180 | 365))
        .unwrap_or_default();
    *POLICY.lock().unwrap_or_else(|e| e.into_inner()) = (limit as usize, days);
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
    // Drain both pipes. Keep complete trailing records for streaming commands such as Ollama.
    if !reader.fill_buf()?.is_empty() {
        if live.is_none() {
            std::io::copy(&mut reader, &mut std::io::sink())?;
            return Err(std::io::Error::other("Command response exceeds size limit"));
        }
        let window = (16 * 1024).min(limit / 2);
        let mut tail = bytes.split_off(bytes.len().saturating_sub(window));
        let mut block = [0; 8192];
        loop {
            let count = reader.read(&mut block)?;
            if count == 0 {
                break;
            }
            tail.extend_from_slice(&block[..count]);
            if tail.len() > window * 2 {
                tail.drain(..tail.len() - window);
            }
        }
        tail.drain(..tail.len().saturating_sub(window));
        bytes.extend_from_slice(b"\n... [output limit]\n");
        if let Some(start) = tail.iter().position(|b| *b == b'\n') {
            bytes.extend_from_slice(&tail[start + 1..]);
        }
    }
    Ok(bytes)
}
// A service can inherit a write end long after the CLI itself exits.
// Poll before every blocking read so cancellation never depends on the writer.
struct Interruptible<T> {
    input: T,
    stop: std::sync::Arc<std::sync::atomic::AtomicBool>,
}
impl<T: Read + std::os::fd::AsRawFd> Read for Interruptible<T> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let mut fd = libc::pollfd {
            fd: self.input.as_raw_fd(),
            events: libc::POLLIN,
            revents: 0,
        };
        while !self.stop.load(Ordering::Acquire) {
            // SAFETY: fd refers to our exclusively owned read end, alive throughout poll.
            let ready = unsafe { libc::poll(&mut fd, 1, 50) };
            if ready > 0 {
                return self.input.read(buf);
            }
            if ready < 0 {
                let error = std::io::Error::last_os_error();
                if error.kind() != std::io::ErrorKind::Interrupted {
                    return Err(error);
                }
            }
        }
        Err(std::io::Error::new(
            std::io::ErrorKind::TimedOut,
            "output capture cancelled",
        ))
    }
}
struct Pipe {
    receiver: std::sync::mpsc::Receiver<std::io::Result<Vec<u8>>>,
    stop: std::sync::Arc<std::sync::atomic::AtomicBool>,
    worker: Option<std::thread::JoinHandle<()>>,
}
impl Drop for Pipe {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}
fn pipe(
    input: impl Read + std::os::fd::AsRawFd + Send + 'static,
    live: Option<bool>,
    limit: usize,
) -> Pipe {
    let (sender, receiver) = std::sync::mpsc::channel();
    let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let stream = Interruptible {
        input,
        stop: stop.clone(),
    };
    let worker = std::thread::spawn(move || {
        let _ = sender.send(capture(stream, live, limit));
    });
    Pipe {
        receiver,
        stop,
        worker: Some(worker),
    }
}
fn collect(
    command: &mut Command,
    live: Option<bool>,
    timeout: std::time::Duration,
) -> std::io::Result<std::process::Output> {
    use std::os::unix::process::CommandExt;
    use std::{
        io::Error,
        time::{Duration, Instant},
    };
    let mut child = command
        .process_group(0)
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
            // SAFETY: this unreaped child is the leader of a dedicated process group.
            // A strictly positive pgid prevents signalling our own group.
            if let Ok(group) = i32::try_from(child.id())
                && group > 1
            {
                unsafe {
                    libc::killpg(group, libc::SIGKILL);
                }
            }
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
    let read = |pipe: Pipe| {
        pipe.receiver
            .recv_timeout(drain_until.saturating_duration_since(Instant::now()))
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
        || args == ["services", "info", "--all", "--json"]
        || args.contains(&"--dry-run")
    {
        return query(command, 120);
    }
    let _operation = Operation::begin(
        "brew",
        args.first().copied().unwrap_or_default(),
        if args.contains(&"--cask") || args.contains(&"--formula") {
            args.last().copied().unwrap_or_default()
        } else {
            ""
        },
    );
    tracked(command, format!("brew {}", args.join(" ")))
}
#[derive(Default, Clone)]
pub(crate) struct Operation((String, String, String));
thread_local! {static OPERATION:std::cell::RefCell<(String,String,String)>=std::cell::RefCell::default();}
impl Operation {
    pub(crate) fn begin(manager: &str, op: &str, id: &str) -> Self {
        Self(OPERATION.replace((manager.into(), op.into(), id.into())))
    }
}
impl Drop for Operation {
    fn drop(&mut self) {
        // Each guard restores the context of the previous operation.
        OPERATION.with(|cell| std::mem::swap(&mut self.0, &mut cell.borrow_mut()));
    }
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
        let (manager, operation, package_id) = OPERATION.with(|cell| cell.borrow().clone());
        log.records.push_front(Entry {
            manager,
            operation,
            package_id,
            id,
            time,
            command: display,
            state: "running".into(),
            duration_ms: None,
            exit_code: None,
        });

        log.save()
    }
    let start = std::time::Instant::now();
    let result = stream(command).and_then(|out| {
        if out.status.success() {
            validate(&out)?;
        }
        Ok(out)
    });
    let mut log = LOG.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(row) = log.records.iter_mut().find(|r| r.id == id) {
        row.duration_ms = Some(start.elapsed().as_millis() as u64);
        row.exit_code = result.as_ref().ok().and_then(|out| out.status.code());
        row.state = if result.as_ref().is_ok_and(|o| o.status.success()) {
            "done"
        } else {
            "failed"
        }
        .into();
    }
    let (limit, days) = *POLICY.lock().unwrap_or_else(|e| e.into_inner());
    retain_history(&mut log.records, time, limit, days);
    log.active = None;
    log.save();
    drop(log);
    use crate::diagnostics::{Event, record};
    let event = if result.as_ref().is_ok_and(|o| o.status.success()) {
        Event::Done
    } else {
        Event::Failed
    };
    record(
        event,
        [
            id,
            start.elapsed().as_millis() as u64,
            result
                .as_ref()
                .ok()
                .and_then(|o| o.status.code())
                .unwrap_or(255) as u64,
        ],
    );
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
    fn retention_limits_finished_entries_without_dropping_active_ones() {
        let mut rows:VecDeque<Entry>=(0..110).map(|id|serde_json::from_value(serde_json::json!({"id":id,"time":100000000-id,"command":"brew list","state":"done"})).unwrap()).collect();
        rows.back_mut().unwrap().state = "running".into();
        retain_history(&mut rows, 100000000, 100, 0);
        assert_eq!(rows.len(), 101);
        retain_history(&mut rows, 200000000, 100, 1);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].state, "running");
    }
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
    fn capped_stream_keeps_final_ollama_result() {
        let mut input = b"progress\n".repeat(10000);
        input.extend_from_slice(b"{\"status\":\"success\"}\n");
        for limit in [128, input.len() - 4] {
            let data = capture(&input[..], Some(false), limit).unwrap();
            assert!(data.ends_with(b"{\"status\":\"success\"}\n"));
        }
        input.extend_from_slice(b"{\"error\":\"offline\"}\n");
        assert!(
            capture(&input[..], Some(false), 128)
                .unwrap()
                .ends_with(b"{\"error\":\"offline\"}\n")
        );
    }
    #[test]
    fn dropping_a_pipe_closes_its_reader_even_while_the_writer_lives() {
        use std::{
            io::PipeReader,
            os::fd::{AsRawFd, RawFd},
            sync::Arc,
        };
        // A concurrent process spawn can briefly inherit the fd even after a direct
        // close. Observe the actual reader's lifetime instead of probing the writer.
        struct Observed(Arc<PipeReader>);
        impl AsRawFd for Observed {
            fn as_raw_fd(&self) -> RawFd {
                self.0.as_raw_fd()
            }
        }
        impl Read for Observed {
            fn read(&mut self, bytes: &mut [u8]) -> std::io::Result<usize> {
                self.0.as_ref().read(bytes)
            }
        }
        let (input, _writer) = std::io::pipe().unwrap();
        let reader = Arc::new(input);
        let lifetime = Arc::downgrade(&reader);
        let worker = pipe(Observed(reader), None, 10);
        assert!(lifetime.upgrade().is_some());
        drop(worker);
        assert!(lifetime.upgrade().is_none());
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
