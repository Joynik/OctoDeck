use crate::brew::journal::query;
use serde_json::Value;
use std::{
    process::Command,
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

static ENABLED: AtomicBool = AtomicBool::new(false);
static PAUSE: AtomicU64 = AtomicU64::new(0);
pub(crate) fn enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}
pub(crate) fn configure(settings: &Value) {
    let enabled = settings["githubCli"] == 1;
    if ENABLED.swap(enabled, Ordering::Relaxed) != enabled {
        PAUSE.store(0, Ordering::Relaxed);
    }
}
pub(crate) fn cli() -> Result<Command, String> {
    let mut cmd = crate::global::program("gh")?;
    cmd.env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env("GH_NO_EXTENSION_UPDATE_NOTIFIER", "1");
    Ok(cmd)
}
#[derive(serde::Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub(crate) enum Session {
    Missing,
    Public,
    Connected { login: String },
    Pending { code: String },
}

static LOGIN: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);
const FAILED: &str = "GitHub · OAuth";

fn device_code(line: &str) -> Option<&str> {
    let code = line
        .split_once("one-time code: ")
        .map(|(_, s)| s.trim())
        .or_else(|| {
            line.split_once("One-time code (")?
                .1
                .split_once(')')
                .map(|(s, _)| s)
        })?;
    (code.len() == 9
        && code.as_bytes()[4] == b'-'
        && code
            .bytes()
            .enumerate()
            .all(|(i, b)| i == 4 || b.is_ascii_uppercase() || b.is_ascii_digit()))
    .then_some(code)
}

fn browser_login(mut gh: Command, open: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    use std::io::{BufRead, BufReader, Read};
    use std::process::Stdio;
    use std::time::{Duration, Instant};
    let mut child = gh
        .args([
            "auth",
            "login",
            "--hostname",
            "github.com",
            "--web",
            "--clipboard",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| FAILED)?;
    let stderr = child.stderr.take().ok_or(FAILED)?;
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    // Only expose the short device code. Never forward process output to the UI or journal.
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stderr.take(65536));
        for line in reader.by_ref().lines().map_while(Result::ok) {
            if let Some(code) = device_code(&line) {
                let _ = tx.send(code.to_owned());
                break;
            }
        }
        drop(tx);
        let _ = std::io::copy(&mut reader, &mut std::io::sink());
    });
    let result = (|| {
        let code = rx
            .recv_timeout(Duration::from_secs(45))
            .map_err(|_| FAILED)?;
        *LOGIN.lock().map_err(|_| FAILED)? = Some(code);
        open()?;
        let deadline = Instant::now() + Duration::from_secs(930);
        while Instant::now() < deadline {
            if let Some(status) = child.try_wait().map_err(|_| FAILED)? {
                return status
                    .success()
                    .then_some(())
                    .ok_or_else(|| FAILED.to_owned());
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        Err(FAILED.into())
    })();
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}

#[tauri::command]
pub(crate) async fn github_login(window: tauri::Window) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let gh = cli()?;
        {
            let mut login = LOGIN.lock().map_err(|_| FAILED)?;
            if login.is_some() {
                return Err(FAILED.into());
            }
            *login = Some(String::new());
        }
        let result = browser_login(gh, || {
            let out = query(
                Command::new("/usr/bin/open").arg("https://github.com/login/device"),
                15,
            )
            .map_err(|_| FAILED)?;
            out.status
                .success()
                .then_some(())
                .ok_or_else(|| FAILED.into())
        });
        *LOGIN.lock().map_err(|_| FAILED)? = None;
        result
    })
    .await
    .map_err(|_| FAILED)??;
    let _ = window.set_focus();
    Ok(())
}

#[tauri::command]
pub(crate) async fn github_status() -> Result<Session, String> {
    if let Some(code) = LOGIN.lock().map_err(|_| FAILED)?.clone() {
        return Ok(Session::Pending { code });
    }
    tauri::async_runtime::spawn_blocking(|| {
        let Ok(mut cmd) = cli() else {
            return Session::Missing;
        };
        let Ok(out) = query(
            cmd.args(["api", "--hostname", "github.com", "user", "--jq", ".login"]),
            60,
        ) else {
            return Session::Public;
        };
        let login = String::from_utf8_lossy(&out.stdout).trim().to_owned();
        if out.status.success()
            && !login.is_empty()
            && login.len() <= 100
            && login
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        {
            Session::Connected { login }
        } else {
            Session::Public
        }
    })
    .await
    .map_err(|_| "offline".to_owned())
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn unpack(bytes: &[u8], time: u64) -> Result<(Value, u64), String> {
    let response = std::str::from_utf8(bytes).map_err(|_| "format")?;
    let (headers, body) = response
        .split_once("\r\n\r\n")
        .or_else(|| response.split_once("\n\n"))
        .ok_or("format")?;
    let header = |key: &str| {
        headers
            .lines()
            .filter_map(|l| l.split_once(':'))
            .find(|(name, _)| name.eq_ignore_ascii_case(key))
            .and_then(|(_, v)| v.trim().parse::<u64>().ok())
    };
    let pause = if header("x-ratelimit-remaining").is_some_and(|n| n <= 3) {
        header("x-ratelimit-reset")
            .unwrap_or(time + 60)
            .clamp(time, time + 3600)
    } else {
        0
    };
    let data = serde_json::from_str(body).map_err(|_| "format")?;
    Ok((data, pause))
}
pub(crate) fn repo(repository: &str, releases: bool) -> Result<Value, String> {
    if !repository
        .split_once('/')
        .is_some_and(|(a, b)| crate::global::part(a) && crate::global::part(b))
    {
        return Err("format".into());
    }
    let time = now();
    if PAUSE.load(Ordering::Relaxed) > time {
        return Err("offline".into());
    }
    let endpoint = format!(
        "repos/{repository}{}",
        if releases {
            "/releases?per_page=20"
        } else {
            ""
        }
    );
    let enabled = ENABLED.load(Ordering::Relaxed);
    let result = if enabled && let Ok(mut cmd) = cli() {
        query(
            cmd.args([
                "api",
                "--hostname",
                "github.com",
                "--include",
                "--method",
                "GET",
                &endpoint,
            ]),
            15,
        )
        .ok()
        .filter(|o| o.status.success())
    } else {
        None
    };
    let out = match result {
        Some(output) => output,
        None => query(
            Command::new("/usr/bin/curl").args([
                "-q",
                "-fsSi",
                "--suppress-connect-headers",
                "--max-time",
                "12",
                "--max-filesize",
                "8388608",
                "-A",
                "ToolAtlas",
                &format!("https://api.github.com/{endpoint}"),
            ]),
            15,
        )
        .map_err(|_| "offline")?,
    };
    if !out.status.success() {
        return Err("offline".into());
    }
    let (data, pause) = unpack(&out.stdout, time)?;
    if enabled == ENABLED.load(Ordering::Relaxed) {
        PAUSE.fetch_max(pause, Ordering::Relaxed);
    }
    Ok(data)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn browser_opens_only_after_a_valid_device_prompt() {
        let mut fake = Command::new("/bin/sh");
        fake.args(["-c", "echo 'First copy your one-time code: TEST-CODE' >&2"]);
        let mut opened = false;
        browser_login(fake, || {
            assert_eq!(LOGIN.lock().unwrap().as_deref(), Some("TEST-CODE"));
            opened = true;
            Ok(())
        })
        .unwrap();
        *LOGIN.lock().unwrap() = None;
        assert!(opened);
        assert!(
            browser_login(Command::new("/usr/bin/false"), || panic!(
                "unexpected browser"
            ))
            .is_err()
        );
    }
    #[test]
    fn only_accepts_device_codes_from_cli_prompts() {
        assert_eq!(
            device_code("! One-time code (ABCD-1234) copied to clipboard"),
            Some("ABCD-1234")
        );
        assert_eq!(
            device_code("! First copy your one-time code: ABCD-EFGH"),
            Some("ABCD-EFGH")
        );
        for line in [
            "ABCD-EFGH",
            "one-time code: abcdefgh",
            "one-time code: ABCD-EFGH more",
        ] {
            assert!(device_code(line).is_none());
        }
    }
    #[test]
    fn respects_remaining_budget_and_rejects_arbitrary_routes() {
        let response=b"HTTP/2 200\r\nX-RateLimit-Remaining: 2\r\nx-ratelimit-reset: 125\r\n\r\n{\"stars\":1}";
        assert_eq!(unpack(response, 100).unwrap().1, 125);
        assert_eq!(unpack(b"HTTP/1.1 200\n\n[]", 100).unwrap().1, 0);
        for s in [
            "../a",
            "org/a?b=c",
            "user/repo/actions",
            "https://github.com",
        ] {
            assert!(repo(s, false).is_err());
        }
    }
}
