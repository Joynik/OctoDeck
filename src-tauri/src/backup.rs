use crate::{brew::journal::query, github, storage};
use base64::prelude::*;
use serde_json::{Value, json};
use std::{fs, sync::Mutex};

const LIMIT: usize = 700_000;
fn private(repo: &Value, owner: &Value, name: &str) -> bool {
    repo["private"] == true
        && repo["visibility"] == "private"
        && repo["owner"]["id"].is_u64()
        && repo["owner"]["id"] == owner["id"]
        && repo["name"] == name
        && repo["permissions"]["push"] == true
}
fn api(method: &str, route: &str, data: Option<&Value>) -> Result<Value, String> {
    let mut cmd = github::cli()?;
    cmd.args(["api", "--hostname", "github.com", "--method", method, route]);
    let mut payload = None;
    if let Some(value) = data {
        let dir = storage::root()
            .map_err(|_| "backupError")?
            .join(format!(".backup-{}", std::process::id()));
        use std::os::unix::fs::DirBuilderExt;
        fs::DirBuilder::new()
            .mode(0o700)
            .create(&dir)
            .map_err(|_| "backupError")?;
        let path = dir.join("payload.json");
        if storage::write(&path, value).is_err() {
            let _ = fs::remove_dir(&dir);
            return Err("backupError".into());
        }
        cmd.arg("--input").arg(&path);
        payload = Some((dir, path));
    }
    let out = query(&mut cmd, 30);
    if let Some((dir, path)) = payload {
        let _ = fs::remove_file(path);
        let _ = fs::remove_dir(dir);
    }
    let out = out.map_err(|_| "backupError")?;
    if !out.status.success() {
        return if method == "GET" && String::from_utf8_lossy(&out.stderr).contains("HTTP 404") {
            Ok(Value::Null)
        } else {
            Err("backupError".into())
        };
    }
    serde_json::from_slice(&out.stdout).map_err(|_| "backupError".into())
}
fn decode(file: &Value) -> Result<Value, String> {
    if file["type"] != "file"
        || file["encoding"] != "base64"
        || file["size"].as_u64().is_none_or(|n| n > LIMIT as u64)
    {
        return Err("backupError".into());
    }
    let raw = file["content"]
        .as_str()
        .ok_or("backupError")?
        .replace(['\r', '\n'], "");
    let bytes = BASE64_STANDARD.decode(raw).map_err(|_| "backupError")?;
    if bytes.len() > LIMIT {
        return Err("backupError".into());
    }
    serde_json::from_slice(&bytes).map_err(|_| "backupError".into())
}
#[tauri::command]
pub(crate) async fn github_backup(
    name: String,
    action: String,
    expected: Option<String>,
    data: Option<Value>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || transfer(name, action, expected, data))
        .await
        .map_err(|_| "backupError".to_string())?
}
fn portable(data: &Value) -> bool {
    data.as_object().is_some_and(|o| o.len() == 2)
        && data["format"] == 1
        && data["settings"].as_object().is_some_and(|o| {
            o.keys().all(|key| {
                matches!(
                    key.as_str(),
                    "packageSets"
                        | "autoSnapshot"
                        | "appCheck"
                        | "catalogCheck"
                        | "packageCheck"
                        | "caskReinstall"
                        | "annotations"
                        | "historyLimit"
                        | "historyDays"
                        | "language"
                        | "serviceRefresh"
                        | "theme"
                        | "accent"
                        | "view"
                        | "installMode"
                        | "collapse"
                        | "hideRight"
                        | "hiddenSections"
                        | "managerOrder"
                        | "enabledManagers"
                        | "managerIcons"
                        | "managerLabels"
                        | "density"
                        | "font"
                        | "fontSize"
                        | "motion"
                        | "widths"
                        | "favorites"
                        | "deferredUpdates"
                        | "excluded"
                        | "following"
                        | "localHolds"
                        | "uvxPins"
                        | "globalFavorites"
                        | "preferredSources"
                )
            })
        })
}
fn transfer(
    name: String,
    action: String,
    expected: Option<String>,
    data: Option<Value>,
) -> Result<Value, String> {
    static LOCK: Mutex<()> = Mutex::new(());
    if !github::enabled() {
        return Err("backupError".into());
    }

    let _guard = LOCK.try_lock().map_err(|_| "busy")?;
    if !crate::global::part(&name)
        || name.len() > 100
        || name.ends_with(".git")
        || name.contains("..")
    {
        return Err("backupError".into());
    }
    let user = api("GET", "user", None)?;
    let login = user["login"]
        .as_str()
        .filter(|s| crate::global::part(s))
        .ok_or("backupError")?;
    let route = format!("repos/{login}/{name}");
    if action == "create" {
        api(
            "POST",
            "user/repos",
            Some(&json!({"name":name,"private":true,"auto_init":true})),
        )?;
    }
    let repo = api("GET", &route, None)?;
    if !private(&repo, &user, &name) {
        return Err("privateRequired".into());
    }
    let mut endpoint = format!("{route}/contents/octodeck.json");
    let mut file = api("GET", &endpoint, None)?;
    if file.is_null() && action != "create" {
        let previous = format!("{route}/contents/toolatlas.json");
        let existing = api("GET", &previous, None)?;
        if !existing.is_null() {
            file = existing;
            endpoint = previous;
        }
    }
    let sha = file["sha"].as_str().unwrap_or_default();
    match action.as_str() {
        "inspect" | "create" => Ok(
            json!({"revision":sha,"owner":login,"payload":if file.is_null(){Value::Null}else{decode(&file)?}}),
        ),
        "push" => {
            if expected.as_deref() != Some(&format!("{login}:{sha}")) {
                return Err("stale".into());
            }
            let data = data.ok_or("backupError")?;
            if !portable(&data) {
                return Err("backupError".into());
            }
            let raw = serde_json::to_vec(&data).map_err(|_| "backupError")?;
            if raw.len() > LIMIT {
                return Err("backupSize".into());
            }
            let mut body = json!({"message":"Save OctoDeck preferences","content":BASE64_STANDARD.encode(raw)});
            if !sha.is_empty() {
                body["sha"] = sha.into();
            }
            let updated = api("PUT", &endpoint, Some(&body))?;
            Ok(json!({"revision":updated["content"]["sha"],"owner":login,"payload":data}))
        }
        _ => Err("backupError".into()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn excludes_host_settings_at_native_boundary() {
        assert!(portable(&json!({"format":1,"settings":{"theme":2}})));
        for key in ["remoteHosts", "githubCli", "token", "password"] {
            assert!(!portable(&json!({"format":1,"settings":{(key):"x"}})));
        }
    }
    #[test]
    fn require_owned_private_repository() {
        let owner = json!({"id":1});
        let mut repo = json!({"private":true,"visibility":"private","owner":owner,"name":"tools","permissions":{"push":true}});
        assert!(private(&repo, &owner, "tools"));
        assert!(!private(&repo, &json!({"id":2}), "tools"));
        repo["private"] = false.into();
        assert!(!private(&repo, &owner, "tools"));
        assert!(decode(&json!({"type":"symlink"})).is_err());
    }
}
