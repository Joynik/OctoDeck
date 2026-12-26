use super::{journal, tools, valid};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::process::Command;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn remote_uninstall_keeps_dependencies() {
        let cmd = transport("host.local", "uninstall --formula foo").unwrap();
        assert_eq!(
            cmd.get_args().last().unwrap(),
            "HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_AUTOREMOVE=1 /opt/homebrew/bin/brew uninstall --formula foo"
        );
    }
    #[test]
    fn ssh_targets_are_data_only() {
        for host in [
            "-F", "a b", "a@b@c", "user@-x", "a;whoami", "@host", "a%h", "a..b",
        ] {
            assert!(!target(host));
        }
        assert!(target("user@Kiri.local"));
        let cmd = transport("user@Kiri.local", "list").unwrap();
        let args: Vec<_> = cmd.get_args().collect();
        assert!(args.contains(&std::ffi::OsStr::new("StrictHostKeyChecking=yes")));
        assert!(args.contains(&std::ffi::OsStr::new("BatchMode=yes")));
    }
    #[test]
    fn mock_inventory_binds_plan_to_host_version_and_pin() {
        let data = serde_json::json!({"formulae":[{"full_name":"foo","installed":[{"version":"1"}],"outdated":true,"versions":{"stable":"2"}}],"casks":[]});
        let mut row = inventory(&data).unwrap().remove(0);
        let cmd = plan("kiri", "upgrade", &row).unwrap();
        assert!(tools::checked(&cmd, Some(&plan("other", "upgrade", &row).unwrap())).is_err());
        let mut changed = data.clone();
        changed["formulae"][0]["revision"] = serde_json::json!(2);
        let rev = inventory(&changed).unwrap().remove(0);
        assert_eq!(rev.latest, "2_2");
        assert!(tools::checked(&plan("kiri", "upgrade", &rev).unwrap(), Some(&cmd)).is_err());
        row.current = "3".into();
        assert!(tools::checked(&plan("kiri", "upgrade", &row).unwrap(), Some(&cmd)).is_err());
        row.pinned = true;
        assert!(plan("kiri", "upgrade", &row).is_err());
        row.id = "foo;pwd".into();
        assert!(plan("kiri", "uninstall", &row).is_err());
    }
}

fn target(s: &str) -> bool {
    let (user, host) = s.split_once('@').map_or((None, s), |(u, h)| (Some(u), h));
    let part = |p: &str| {
        !p.is_empty()
            && p.len() <= 63
            && !p.starts_with('-')
            && p.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
    };
    host.len() <= 253 && user.is_none_or(part) && host.split('.').all(part)
}
fn transport(host: &str, args: &str) -> Result<Command, String> {
    if !target(host) {
        return Err("invalid".into());
    }
    let mut cmd = Command::new("/usr/bin/ssh");
    cmd.args([
        "-F",
        "none",
        "-T",
        "-n",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "UpdateHostKeys=no",
        "-o",
        "ForwardAgent=no",
        "-o",
        "ClearAllForwardings=yes",
        "-o",
        "ConnectTimeout=8",
        "--",
        host,
    ]);
    cmd.arg(format!(
        "HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_AUTOREMOVE=1 /opt/homebrew/bin/brew {args}"
    ));
    Ok(cmd)
}
#[derive(Serialize, Deserialize)]
pub(crate) struct Row {
    id: String,
    cask: bool,
    current: String,
    latest: String,
    pinned: bool,
    outdated: bool,
}
fn inventory(data: &Value) -> Result<Vec<Row>, String> {
    let mut rows = vec![];
    for (key, cask) in [("formulae", false), ("casks", true)] {
        for item in data[key].as_array().ok_or("format")? {
            let id = item[if cask { "full_token" } else { "full_name" }]
                .as_str()
                .filter(|v| valid(v))
                .ok_or("format")?;
            let (current, latest) = super::package::versions(item, cask);
            rows.push(Row {
                id: id.into(),
                cask,
                current: current.unwrap_or_default().into(),
                latest,
                pinned: item["pinned"] == true,
                outdated: item["outdated"] == true,
            });
        }
    }
    Ok(rows)
}
fn plan(host: &str, op: &str, p: &Row) -> Result<String, String> {
    if !target(host)
        || !valid(&p.id)
        || p.pinned
        || !match op {
            "install" => p.current.is_empty(),
            "upgrade" => !p.current.is_empty() && p.outdated,
            "uninstall" => !p.current.is_empty(),
            _ => false,
        }
    {
        return Err("stale".into());
    }
    Ok(format!(
        "{host} · {} → {}\nbrew {op} {} {}",
        p.current,
        if op == "uninstall" { "—" } else { &p.latest },
        if p.cask { "--cask" } else { "--formula" },
        p.id
    ))
}
fn inspect(host: &str, args: &str) -> Result<Vec<Row>, String> {
    let output = journal::query(&mut transport(host, args)?, 45).map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err("sshFailed".into());
    }
    inventory(&serde_json::from_slice(&output.stdout).map_err(|_| "format")?)
}
#[tauri::command]
pub(crate) async fn remote_inventory(host: String) -> Result<Vec<Row>, String> {
    tauri::async_runtime::spawn_blocking(move || inspect(&host, "info --installed --json=v2"))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) async fn remote_action(
    host: String,
    id: String,
    cask: bool,
    op: String,
    confirmed: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !valid(&id)
            || id.len() > 255
            || !matches!(op.as_str(), "install" | "uninstall" | "upgrade")
        {
            return Err("invalid".into());
        }
        let flag = if cask { "--cask" } else { "--formula" };
        let rows = inspect(&host, &format!("info --json=v2 {flag} {id}"))?;
        let p = rows
            .iter()
            .find(|p| p.id == id && p.cask == cask)
            .ok_or("stale")?;
        let display = plan(&host, &op, p)?;
        if tools::checked(&display, confirmed.as_deref())? {
            if op == "uninstall" {
                crate::auth::check("removal")?;
            }
            let _operation = journal::Operation::begin("ssh", &op, &id);
            let out = journal::tracked(
                &mut transport(&host, &format!("{op} {flag} {id}"))?,
                display.clone(),
            )
            .map_err(|_| "sshUnknown")?;
            if out.status.code() == Some(255) {
                return Err("sshUnknown".into());
            }
            if !out.status.success() {
                return Err("sshFailed".into());
            }
        }
        Ok(display)
    })
    .await
    .map_err(|e| e.to_string())?
}
