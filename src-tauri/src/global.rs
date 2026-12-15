pub(crate) mod access;
mod npx;
mod parse;
pub(crate) mod registry;
pub(crate) mod skill_info;
mod uvx;
use crate::{brew::journal, storage};
use parse::Item;
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, process::Command};

#[derive(Clone, Copy, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Manager {
    Cargo,
    Uv,
    Uvx,
    Npm,
    Npx,
    Bun,
    Mas,
    Skills,
}
use Manager::*;
#[derive(Serialize)]
pub(crate) struct Inventory {
    items: Vec<Item>,
    notice: String,
}

fn program(name: &str) -> Result<Command, String> {
    let home = storage::home().map_err(|e| e.to_string())?;
    let mut dirs = vec![
        home.join(".cargo/bin"),
        home.join(".bun/bin"),
        home.join(".local/bin"),
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
    ];
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path).filter(|p| p.is_absolute()));
    }
    let exe = dirs
        .iter()
        .map(|d| d.join(name))
        .find(|p| p.is_file())
        .ok_or_else(|| format!("CLI: {name}"))?;
    let mut cmd = Command::new(exe);
    cmd.current_dir("/")
        .env(
            "PATH",
            std::env::join_paths(dirs).map_err(|e| e.to_string())?,
        )
        .env("NO_COLOR", "1")
        .env("npm_config_update_notifier", "false");
    Ok(cmd)
}
fn read(name: &str, args: &[&str]) -> Result<String, String> {
    use std::{
        io::Read,
        process::Stdio,
        thread,
        time::{Duration, Instant},
    };
    fn drain(
        mut pipe: impl Read + Send + 'static,
    ) -> std::sync::mpsc::Receiver<std::io::Result<String>> {
        let (tx, rx) = std::sync::mpsc::channel();
        thread::spawn(move || {
            let mut bytes = vec![];
            let result = pipe
                .read_to_end(&mut bytes)
                .map(|_| String::from_utf8_lossy(&bytes).into_owned());
            let _ = tx.send(result);
        });
        rx
    }
    let mut child = program(name)?
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let stdout = drain(child.stdout.take().ok_or("stdout")?);
    let stderr = drain(child.stderr.take().ok_or("stderr")?);
    let deadline = Instant::now() + Duration::from_secs(60);
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status;
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("{name}: timeout (60s)"));
        }
        thread::sleep(Duration::from_millis(30));
    };
    let collect = |rx: std::sync::mpsc::Receiver<std::io::Result<String>>| {
        rx.recv_timeout(deadline.saturating_duration_since(Instant::now()))
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())
    };
    let out = collect(stdout)?;
    let err = collect(stderr)?;
    let outdated = name == "npm"
        && status.code() == Some(1)
        && args.first() == Some(&"outdated")
        && npm_updates(&out);
    if !status.success() && !outdated {
        return Err(format!("{name} ({status}) {err} {out}"));
    }
    Ok(out)
}

fn npm_updates(text: &str) -> bool {
    serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(text)
        .is_ok_and(|rows| !rows.is_empty() && rows.values().all(|v| v["latest"].is_string()))
}
fn list(manager: Manager) -> Result<Vec<Item>, String> {
    if matches!(manager, Uv | Cargo) {
        access::directory(manager)?;
    }
    match manager {
        Uvx => uvx::list(),
        Cargo => parse::cargo(&storage::home().map_err(|e| e.to_string())?),
        Uv => Ok(parse::tools(&read(
            "uv",
            &[
                "tool",
                "list",
                "--show-version-specifiers",
                "--no-cache",
                "--color",
                "never",
            ],
        )?)),
        Npx => npx::list(),
        Npm => parse::npm(&read("npm", &["list", "--global", "--depth=0", "--json"])?),
        Bun => Ok(parse::bun(&read("bun", &["pm", "ls", "-g"])?)),
        Mas => parse::apps(&read("mas", &["list", "--json"])?),
        Skills => parse::skills(&storage::home().map_err(|e| e.to_string())?),
    }
}
fn check(manager: Manager, items: &mut [Item]) -> Result<(), String> {
    let output = match manager {
        Cargo => read("cargo", &["install-update", "--list"])?,
        Uv => read(
            "uv",
            &[
                "tool",
                "list",
                "--no-cache",
                "--outdated",
                "--color",
                "never",
            ],
        )?,
        Npx => return npx::check(items),
        Uvx => return uvx::check(items),
        Npm => read("npm", &["outdated", "-g", "--json"])?,
        Bun => read("bun", &["outdated", "-g"])?,
        Mas => read("mas", &["outdated", "--inaccurate"])?,
        Skills => return Ok(()),
    };
    parse::updates(manager, items, &output)
}
#[tauri::command]
pub(crate) async fn inventory_global(manager: Manager, updates: bool) -> Result<Inventory, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut items = list(manager)?;
        items.sort_by_cached_key(|p| p.name.to_lowercase());
        let notice = if updates && !items.is_empty() {
            check(manager, &mut items).err().unwrap_or_default()
        } else {
            String::new()
        };
        Ok(Inventory { items, notice })
    })
    .await
    .map_err(|e| e.to_string())?
}
fn numeric(id: &str) -> bool {
    !id.is_empty() && id.len() <= 18 && id.bytes().all(|b| b.is_ascii_digit())
}
#[tauri::command]
pub(crate) async fn store_info(id: String) -> Result<serde_json::Value, String> {
    if !numeric(&id) {
        return Err("invalid".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let data = read("mas", &["lookup", "--json", &id])?;
        let v: serde_json::Value = serde_json::from_str(&data).map_err(|e| e.to_string())?;
        Ok(v)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn part(s: &str) -> bool {
    s.len() <= 180
        && s.starts_with(|c: char| c.is_ascii_alphanumeric())
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}
fn valid(m: Manager, s: &str) -> bool {
    part(s)
        || matches!(m, Npm | Bun)
            && s.strip_prefix('@')
                .and_then(|v| v.split_once('/'))
                .is_some_and(|(a, b)| part(a) && part(b))
}
fn skill_url(s: &str) -> Result<String, String> {
    let url = tauri::Url::parse(s).map_err(|_| "skillLink")?;
    if url.scheme() != "https"
        || !matches!(url.host_str(), Some("www.skills.sh" | "skills.sh"))
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("skillLink".into());
    }
    let parts = url.path().trim_matches('/').split('/').collect::<Vec<_>>();
    let [owner, repo, skill] = parts.as_slice() else {
        return Err("skillLink".into());
    };
    if !parts.iter().all(|v| part(v)) {
        return Err("skillLink".into());
    }
    Ok(format!("https://github.com/{owner}/{repo} --skill {skill}"))
}
fn plan(m: Manager, op: &str, id: &str) -> Result<String, String> {
    if m == Skills && op == "check" && id.is_empty() {
        return Ok("npx --yes skills@1.11.0 check -g".into());
    }
    if m == Skills && op == "install" {
        return Ok(format!(
            "npx --yes skills@1.11.0 add {} --global --agent universal --yes",
            skill_url(id)?
        ));
    }
    if !valid(m, id)
        || matches!(m, Npm | Bun)
            && matches!(id, "npm" | "node" | "bun" | "bunx" | "corepack" | "npx")
        || m == Skills && matches!(id, "all" | "*")
    {
        return Err("invalid".into());
    }
    let prefix = match (m, op) {
        (Cargo, "install") => "cargo install --locked",
        (Cargo, "upgrade") => "cargo install-update",
        (Cargo, "remove") => "cargo uninstall",
        (Uv, "install") => "uv tool install",
        (Uv, "upgrade") => "uv tool upgrade",
        (Uv, "remove") => "uv tool uninstall",
        (Npm, "install") => "npm install -g",
        (Npm, "upgrade") => "npm update -g",
        (Npm, "remove") => "npm uninstall -g",
        (Bun, "install") => "bun add -g",
        (Bun, "upgrade") => "bun update -g",
        (Bun, "remove") => "bun remove -g",
        (Skills, "upgrade") => "npx --yes skills@1.11.0 update -g -y",
        (Skills, "remove") => "npx --yes skills@1.11.0 remove -g -y",
        _ => return Err("invalid".into()),
    };
    Ok(format!("{prefix} {id}"))
}

#[tauri::command]
pub(crate) async fn global_action(
    manager: Manager,
    op: String,
    id: String,
    confirmed: Option<String>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if manager == Uvx {
            return uvx::action(&op, &id, confirmed.as_deref());
        }
        if manager == Npx {
            return npx::action(&op, &id, confirmed.as_deref());
        }
        let display = plan(manager, &op, &id)?;
        if manager == Skills && op == "install" {
            let url = tauri::Url::parse(&id).map_err(|_| "skillLink")?;
            let name = url
                .path()
                .trim_end_matches('/')
                .rsplit('/')
                .next()
                .ok_or("invalid")?;
            let dest = storage::home()
                .map_err(|e| e.to_string())?
                .join(".agents/skills")
                .join(name);
            match dest.symlink_metadata() {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                _ => return Err("skillExists".into()),
            }
        }
        let mut args = display.split_ascii_whitespace();
        let mut cmd = program(args.next().ok_or("invalid")?)?;
        cmd.args(args);
        if op != "install"
            && op != "check"
            && !list(manager)?
                .iter()
                .any(|p| p.id == id && p.managed && (op != "upgrade" || p.upgradable))
        {
            return Err("stale".into());
        }
        let Some(expected) = confirmed else {
            return Ok(display);
        };
        if expected != display || journal::active() {
            return Err("stale".into());
        }
        let out = journal::tracked(&mut cmd, display).map_err(|e| e.to_string())?;
        let text = format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
        if out.status.success() {
            Ok(text)
        } else {
            Err(format!("{}: {text}", out.status))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn search_global(manager: Manager, query: String) -> Result<Vec<Item>, String> {
    let q = query.trim().to_owned();
    if manager == Skills && q.starts_with("https://") {
        skill_url(&q)?;
        let url = tauri::Url::parse(&q).map_err(|_| "skillLink")?;
        let path = url.path().trim_matches('/');
        let (source, name) = path.rsplit_once('/').ok_or("skillLink")?;
        return Ok(vec![Item {
            id: format!("https://skills.sh/{path}"),
            name: name.into(),
            detail: source.into(),
            managed: true,
            ..Item::default()
        }]);
    }
    if q.is_empty()
        || q.len() > 96
        || q.starts_with('-')
        || !q
            .chars()
            .all(|c| c.is_alphanumeric() || " _-@./".contains(c))
    {
        return Err("invalid".into());
    }
    tauri::async_runtime::spawn_blocking(move || parse::catalog(manager, &q))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn npm_nonzero_only_accepts_update_reports() {
        assert!(npm_updates(r#"{"x":{"latest":"1.2.3"}}"#));
        assert!(!npm_updates(r#"{"error":{"code":"E404"}}"#));
        assert!(!npm_updates("{}"));
    }
    #[test]
    fn skills_are_global_and_scoped() {
        let link = "https://www.skills.sh/flowkit-labs/skills/reddit-automation";
        assert_eq!(
            plan(Skills, "install", link).unwrap(),
            "npx --yes skills@1.11.0 add https://github.com/flowkit-labs/skills --skill reddit-automation --global --agent universal --yes"
        );
        for value in [
            "https://skills.sh.evil/a/b/c",
            "https://skills.sh/x/y/*",
            "https://skills.sh/x/y/--all",
            "file:///a/b/c",
        ] {
            assert!(plan(Skills, "install", value).is_err());
        }
        assert_eq!(
            plan(Skills, "remove", "reddit-automation").unwrap(),
            "npx --yes skills@1.11.0 remove -g -y reddit-automation"
        );
    }
    #[test]
    fn actions_never_accept_paths_or_flags() {
        for m in [Npm, Bun, Uv, Cargo, Skills, Mas] {
            for id in ["", "--all", "../local", "a b", "a;rm", "*"] {
                assert!(plan(m, "remove", id).is_err())
            }
        }
        assert!(plan(Mas, "remove", "123").is_err());
        assert!(plan(Npm, "remove", "npm").is_err());
        assert_eq!(
            plan(Bun, "install", "@org/pkg").unwrap(),
            "bun add -g @org/pkg"
        );
        assert_eq!(
            plan(Uv, "upgrade", "uvx-test").unwrap(),
            "uv tool upgrade uvx-test"
        );
    }
}
