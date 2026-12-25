use serde::{Deserialize, Serialize};
use std::{ffi::CString, sync::Mutex};
#[derive(Default, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct Rules {
    pub launch: bool,
    pub removal: bool,
    pub batch: bool,
    pub cleanup: bool,
    pub quarantine: bool,
    pub restore: bool,
}
fn read() -> Result<Rules, String> {
    let root = crate::storage::root().map_err(|_| "authUnavailable")?;
    crate::storage::import_security(&root).map_err(|_| "authUnavailable")?;
    let path = root.join("security.json");
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| "authUnavailable".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Rules::default()),
        Err(_) => Err("authUnavailable".into()),
    }
}
unsafe extern "C" {
    fn atlas_verify(reason: *const std::ffi::c_char) -> i32;
}
fn result(code: i32) -> Result<(), String> {
    match code {
        0 => Ok(()),
        1 => Err("authDenied".into()),
        _ => Err("authUnavailable".into()),
    }
}
fn verify(reason: &str) -> Result<(), String> {
    static PROMPT: Mutex<()> = Mutex::new(());
    let _lock = PROMPT.try_lock().map_err(|_| "busy")?;
    let reason = CString::new(reason).map_err(|_| "authDenied")?;
    // SAFETY: the bridge creates an NSString during this call, while the CString is live.
    result(unsafe { atlas_verify(reason.as_ptr()) })
}
fn enforce(
    rules: Rules,
    key: &str,
    prompt: impl FnOnce(&str) -> Result<(), String>,
) -> Result<(), String> {
    let (required, reason) = match key {
        "launch" => (rules.launch, "Unlock OctoDeck"),
        "removal" => (rules.removal, "Remove a package"),
        "cleanup" => (rules.cleanup, "Clean up Homebrew"),
        "batch" => (rules.batch, "Run a batch of package operations"),
        "restore" => (rules.restore, "Restore selected packages"),
        "quarantine" => (rules.quarantine, "Change quarantine for this application"),
        _ => return Err("authDenied".into()),
    };
    if required {
        prompt(reason)?;
    }
    Ok(())
}
pub(crate) fn check(key: &str) -> Result<(), String> {
    enforce(read()?, key, verify)
}

#[tauri::command]
pub(crate) async fn security_rules(next: Option<Rules>, unlock: bool) -> Result<Rules, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let rules = read()?;
        if unlock {
            enforce(rules, "launch", verify)?;
        }
        if let Some(value) = next
            && value != rules
        {
            verify("Change OctoDeck authentication settings")?;
            let path = crate::storage::root()
                .map_err(|e| e.to_string())?
                .join("security.json");
            crate::storage::write(&path, &value).map_err(|e| e.to_string())?;
            return Ok(value);
        }
        Ok(rules)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn authorize_batch() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| check("batch"))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) async fn authorize_restore() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| check("restore"))
        .await
        .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unlocking_and_removal_are_independent_and_fail_closed() {
        let rules = Rules {
            removal: true,
            ..Rules::default()
        };
        assert!(enforce(rules, "launch", |_| panic!()).is_ok());
        for code in [1, 2, -1] {
            assert!(enforce(rules, "removal", |_| result(code)).is_err());
        }
        assert!(enforce(rules, "removal", |_| result(0)).is_ok());
        assert!(enforce(rules, "invalid", |_| Ok(())).is_err());
    }
}
