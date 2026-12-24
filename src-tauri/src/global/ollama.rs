use super::{Item, journal, part};
use serde_json::{Value, json};
use std::{io, process::Command};

fn valid(id: &str) -> bool {
    let (name, tag) = id.split_once(':').unwrap_or((id, "latest"));
    id.len() <= 192
        && part(tag)
        && !tag.contains("..")
        && name.split('/').count() <= 3
        && name.split('/').all(|s| part(s) && !s.contains(".."))
}

pub(super) fn request(endpoint: &str) -> Command {
    let mut cmd = Command::new("/usr/bin/curl");
    cmd.args([
        "-q",
        "--silent",
        "--show-error",
        "--fail-with-body",
        "--noproxy",
        "*",
        "--connect-timeout",
        "4",
        "--no-buffer",
    ])
    .arg(format!("http://127.0.0.1:11434/api/{endpoint}"));
    cmd
}

fn parse(raw: &[u8]) -> Result<Vec<Item>, String> {
    let data: Value = serde_json::from_slice(raw).map_err(|e| e.to_string())?;
    Ok(data["models"]
        .as_array()
        .ok_or("invalid")?
        .iter()
        .filter_map(|model| {
            let id = model["name"].as_str()?;
            let bytes = model["size"].as_u64()?;
            let size = if bytes >= 1_000_000_000 {
                format!("{:.2} GB", bytes as f64 / 1e9)
            } else {
                format!("{:.1} MB", bytes as f64 / 1e6)
            };
            let details = &model["details"];
            let detail = ["family", "parameter_size", "quantization_level"]
                .iter()
                .filter_map(|k| details[k].as_str())
                .filter(|v| !v.is_empty())
                .collect::<Vec<_>>()
                .join(" · ");
            Some(Item {
                id: id.into(),
                name: id.into(),
                current: size,
                detail,
                managed: valid(id),
                upgradable: valid(id),
                ..Item::default()
            })
        })
        .collect())
}

pub(super) fn list() -> Result<Vec<Item>, String> {
    let out = journal::query(&mut request("tags"), 15).map_err(|_| "ollamaOffline")?;
    if !out.status.success() {
        return Err("ollamaOffline".into());
    }
    parse(&out.stdout)
}

fn complete(raw: &[u8]) -> io::Result<()> {
    let line = raw
        .split(|b| *b == b'\n')
        .rev()
        .find(|line| !line.is_empty())
        .unwrap_or_default();
    let last: Value = serde_json::from_slice(line).map_err(io::Error::other)?;
    if last["status"] == "success" && last["error"].is_null() {
        return Ok(());
    }
    Err(io::Error::other(
        last["error"]
            .as_str()
            .unwrap_or("Incomplete Ollama download")
            .to_owned(),
    ))
}

fn plan(op: &str, id: &str) -> Result<String, String> {
    if !valid(id) {
        return Err("invalid".into());
    }
    match op {
        "install" | "upgrade" => Ok(format!("ollama pull {id}")),
        "remove" => Ok(format!("ollama rm {id}")),
        _ => Err("invalid".into()),
    }
}

pub(super) fn action(op: &str, id: &str, confirmed: Option<&str>) -> Result<String, String> {
    let display = plan(op, id)?;
    let Some(expected) = confirmed else {
        return Ok(display);
    };
    if expected != display || journal::active() {
        return Err("stale".into());
    }
    let remove = op == "remove";
    if remove && !list()?.iter().any(|item| item.id == id) {
        return Err("stale".into());
    }
    let mut cmd = request(if remove { "delete" } else { "pull" });
    let mut body = json!({"model":id});
    if remove {
        cmd.args(["-X", "DELETE"]);
    } else {
        body["stream"] = json!(true);
    }
    cmd.args([
        "-H",
        "Content-Type: application/json",
        "--data-binary",
        &body.to_string(),
    ]);
    let output = journal::tracked_checked(&mut cmd, display, |out| {
        if remove {
            Ok(())
        } else {
            complete(&out.stdout)
        }
    })
    .map_err(|e| e.to_string())?;
    if output.status.success() {
        return Ok(String::new());
    }
    let error = serde_json::from_slice::<Value>(&output.stdout)
        .ok()
        .and_then(|data| data["error"].as_str().map(str::to_owned));
    Err(error.unwrap_or_else(|| String::from_utf8_lossy(&output.stderr).into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_tagged_models_and_rejects_injected_options() {
        for name in [
            "mistral",
            "qwen3.5:9b",
            "team/llama:Q4_K_M",
            "hf.co/org/model:Q4",
        ] {
            assert_eq!(
                plan("install", name).unwrap(),
                format!("ollama pull {name}")
            );
        }
        for name in [
            "",
            "--help",
            "../../x",
            "model:",
            "model:tag:x",
            "bad name",
            "http://example.org",
        ] {
            assert!(plan("install", name).is_err());
        }
        assert!(action("install", "mistral", Some("ollama pull other")).is_err());
    }
    #[test]
    fn stream_requires_final_success() {
        assert!(complete(b"{\"status\":\"loading\"}\n{\"status\":\"success\"}\n").is_ok());
        for raw in [r#"{"status":"loading"}"#, r#"{"error":"not found"}"#, ""] {
            assert!(complete(raw.as_bytes()).is_err());
        }
    }
    #[test]
    fn inventory_keeps_tag_and_size() {
        let rows=parse(br#"{"models":[{"name":"test:q4","size":4020000000,"details":{"family":"demo","parameter_size":"7B"}}]}"#).unwrap();
        assert_eq!(rows[0].id, "test:q4");
        assert_eq!(rows[0].current, "4.02 GB");
        assert_eq!(rows[0].detail, "demo · 7B");
    }
}
