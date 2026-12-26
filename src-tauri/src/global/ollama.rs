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
                origin: if model["remote_model"]
                    .as_str()
                    .is_some_and(|v| !v.is_empty())
                    || model["remote_host"].as_str().is_some_and(|v| !v.is_empty())
                    || id.ends_with(":cloud")
                    || id.ends_with("-cloud")
                {
                    "Cloud"
                } else {
                    "Local"
                }
                .into(),
                digest: model["digest"]
                    .as_str()
                    .unwrap_or_default()
                    .trim_start_matches("sha256:")
                    .into(),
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

fn manifest(id: &str) -> Option<String> {
    if !valid(id) {
        return None;
    }
    let (name, tag) = id.split_once(':').unwrap_or((id, "latest"));
    let (registry, path) = match name.split('/').count() {
        1 => ("registry.ollama.ai", format!("library/{name}")),
        2 => ("registry.ollama.ai", name.to_owned()),
        _ => {
            let (host, path) = name.split_once('/')?;
            if !matches!(host, "hf.co" | "huggingface.co" | "registry.ollama.ai") {
                return None;
            }
            (host, path.to_owned())
        }
    };
    Some(format!("https://{registry}/v2/{path}/manifests/{tag}"))
}
fn digest(headers: &str) -> Option<&str> {
    headers.lines().find_map(|line| {
        let (key, value) = line.split_once(':')?;
        let value = value.trim().trim_start_matches("sha256:");
        (matches!(
            key.to_ascii_lowercase().as_str(),
            "ollama-content-digest" | "docker-content-digest"
        ) && value.len() == 64
            && value.bytes().all(|b| b.is_ascii_hexdigit()))
        .then_some(value)
    })
}
fn remote(id: &str) -> Result<String, String> {
    let url = manifest(id).ok_or("invalid")?;
    let out = journal::query(
        Command::new("/usr/bin/curl").args([
            "-q",
            "-fsSI",
            "--max-time",
            "6",
            "--proto",
            "=https",
            "-H",
            "Accept: application/vnd.docker.distribution.manifest.v2+json",
            &url,
        ]),
        8,
    )
    .map_err(|_| "modelCheck")?;
    let headers = String::from_utf8_lossy(&out.stdout);
    if !out.status.success()
        || !headers
            .lines()
            .any(|line| line.starts_with("HTTP/") && line.split_whitespace().nth(1) == Some("200"))
    {
        return Err(if headers.contains(" 404") {
            "invalid"
        } else {
            "modelCheck"
        }
        .into());
    }
    digest(&headers)
        .map(str::to_owned)
        .ok_or_else(|| "modelCheck".into())
}
pub(super) fn check(items: &mut [Item]) -> Result<(), String> {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(8);
    let mut missed = false;
    for chunk in items.chunks_mut(4) {
        if std::time::Instant::now() >= deadline {
            return Err("modelCheck".into());
        }
        std::thread::scope(|scope| {
            let jobs = chunk
                .iter_mut()
                .filter(|p| p.origin != "Cloud")
                .map(|row| {
                    scope.spawn(move || {
                        if !row.managed
                            || row.digest.len() != 64
                            || !row.digest.bytes().all(|b| b.is_ascii_hexdigit())
                        {
                            return false;
                        }
                        let Ok(hash) = remote(&row.id) else {
                            return false;
                        };
                        if !hash.eq_ignore_ascii_case(&row.digest) {
                            row.latest = hash[..12].into();
                        }
                        true
                    })
                })
                .collect::<Vec<_>>();
            for job in jobs {
                missed |= !job.join().unwrap_or(false);
            }
        });
    }
    if missed {
        Err("modelCheck".into())
    } else {
        Ok(())
    }
}

pub(super) fn plan(op: &str, id: &str) -> Result<String, String> {
    if !valid(id) {
        return Err("invalid".into());
    }
    match op {
        "install" | "upgrade" => Ok(format!("ollama pull {id}")),
        "remove" => Ok(format!("ollama rm {id}")),
        _ => Err("invalid".into()),
    }
}

fn allowed(op: &str, items: &[Item], id: &str, expected: Option<&str>) -> bool {
    op == "install"
        || expected.is_some_and(|hash| {
            hash.len() == 64
                && hash.bytes().all(|b| b.is_ascii_hexdigit())
                && items
                    .iter()
                    .any(|item| item.id == id && item.digest.eq_ignore_ascii_case(hash))
        })
}
pub(super) fn action(
    op: &str,
    id: &str,
    confirmed: Option<&str>,
    original: Option<&str>,
) -> Result<String, String> {
    let display = plan(op, id)?;
    let Some(expected) = confirmed else {
        if op == "install" {
            remote(id)?;
        }
        return Ok(display);
    };
    if expected != display || journal::active() {
        return Err("stale".into());
    }
    let remove = op == "remove";
    let items = if op == "install" { Vec::new() } else { list()? };
    if !allowed(op, &items, id, original) {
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
        assert!(action("install", "mistral", Some("ollama pull other"), None).is_err());
    }
    #[test]
    fn manifest_checks_are_scoped_and_do_not_pull_weights() {
        assert_eq!(
            manifest("a:7b").unwrap(),
            "https://registry.ollama.ai/v2/library/a/manifests/7b"
        );
        assert_eq!(
            manifest("team/a").unwrap(),
            "https://registry.ollama.ai/v2/team/a/manifests/latest"
        );
        assert!(manifest("evil.example/team/a").is_none());
        assert!(manifest("../a").is_none());
        let hash = "b".repeat(64);
        assert_eq!(
            digest(&format!("Ollama-Content-Digest: {hash}")),
            Some(hash.as_str())
        );
        assert_eq!(digest("Ollama-Content-Digest: short"), None);
        let items =
            parse(br#"{"models":[{"name":"test:cloud","size":2,"remote_model":"x"}]}"#).unwrap();
        assert_eq!(items[0].origin, "Cloud");
    }
    #[test]
    fn incomplete_local_metadata_is_not_a_successful_check() {
        let mut rows = parse(br#"{"models":[{"name":"test:cloud","size":1},{"name":"demo","size":1,"digest":"short"}]}"#).unwrap();
        assert!(check(&mut rows[..1]).is_ok());
        assert_eq!(check(&mut rows), Err("modelCheck".into()));
    }
    #[test]
    fn queued_upgrade_and_removal_require_same_local_model() {
        let hash = "a".repeat(64);
        let rows = [Item {
            id: "demo".into(),
            digest: hash.clone(),
            ..Item::default()
        }];
        for op in ["upgrade", "remove"] {
            assert!(allowed(op, &rows, "demo", Some(&hash)));
            assert!(!allowed(op, &rows, "demo", Some(&"b".repeat(64))));
            assert!(!allowed(op, &rows, "demo", None));
        }
        assert!(allowed("install", &[], "demo", None));
        assert!(!allowed("remove", &rows, "demo", Some(&"b".repeat(64))));
        assert!(!allowed("remove", &[], "demo", Some(&hash)));
        assert!(!allowed("remove", &rows, "demo", None));
        assert!(!allowed("remove", &rows, "other", Some(&hash)));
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
