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
#[tauri::command]
pub(crate) async fn github_login() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let gh = cli()?;
        // Pass the discovered executable as data. Never accept a command from the WebView.
        let script = r#"on run argv
            set binaryPath to quoted form of (item 1 of argv)
            tell application "Terminal"
                do script (binaryPath & " auth login --hostname github.com --web")
                activate
            end tell
        end run"#;
        let output = query(
            Command::new("/usr/bin/osascript")
                .args(["-e", script])
                .arg(gh.get_program()),
            60,
        )
        .map_err(|e| e.to_string())?;
        if output.status.success() {
            Ok(())
        } else {
            Err("Terminal · gh auth login".into())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn github_status() -> Result<&'static str, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let Ok(mut cmd) = cli() else {
            return "missing";
        };
        if query(
            cmd.args(["auth", "status", "--active", "--hostname", "github.com"]),
            10,
        )
        .is_ok_and(|o| o.status.success())
        {
            "connected"
        } else {
            "public"
        }
    })
    .await
    .map_err(|_| "offline".to_string())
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
