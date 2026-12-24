pub(crate) mod access;
mod android;
pub(crate) mod availability;
mod bunx;
mod dart;
mod go;
mod mise;
mod npx;
mod ollama;
mod parse;
mod pnpm;
mod python;
pub(crate) mod registry;
mod rustup;
pub(crate) mod skill_info;
mod uvx;
pub(crate) mod versions;
use crate::{brew::journal, storage};
use parse::Item;
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, process::Command};

#[derive(Clone, Copy, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Manager {
    Cargo,
    Rustup,
    Android,
    Ollama,
    Mise,
    Pnpm,
    Go,
    Dart,
    Pip,
    Pipx,
    Uv,
    Uvx,
    Npm,
    Npx,
    Bun,
    Bunx,
    Mas,
    Skills,
}
use Manager::*;
#[derive(Serialize)]
pub(crate) struct Inventory {
    items: Vec<Item>,
    notice: String,
    python: Option<python::Context>,
}

pub(crate) fn program(name: &str) -> Result<Command, String> {
    let home = storage::home().map_err(|e| e.to_string())?;
    let mut dirs = vec![
        home.join(".cargo/bin"),
        home.join(".bun/bin"),
        home.join(".local/bin"),
        home.join("Library/pnpm"),
        home.join("Library/pnpm/bin"),
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
    ];
    if let Some(path) = std::env::var_os("PATH") {
        dirs.extend(std::env::split_paths(&path).filter(|p| p.is_absolute()));
    }
    let exe = crate::local_paths::resolve(name)?
        .or_else(|| {
            dirs.iter()
                .map(|d| d.join(name))
                .find(|p| availability::executable(p))
        })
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
pub(crate) fn detected_path(key: &str, python: Option<&str>) -> Option<PathBuf> {
    let command = match key {
        "appdir" => return Some("/Applications".into()),
        "brew" => {
            return Some(PathBuf::from(crate::brew::BREW)).filter(|p| availability::executable(p));
        }
        "sdkmanager" => android::program().ok()?,
        "python3" => {
            let paths = python::interpreters();
            return python
                .and_then(|p| paths.iter().find(|v| v.as_str() == p))
                .or_else(|| paths.first())
                .map(PathBuf::from);
        }
        "ollama" => {
            return program(key)
                .ok()
                .map(|c| PathBuf::from(c.get_program()))
                .or_else(availability::app);
        }
        _ => program(key).ok()?,
    };
    Some(command.get_program().into())
}
fn read(name: &str, args: &[&str]) -> Result<String, String> {
    let result =
        journal::query(program(name)?.args(args), 60).map_err(|e| format!("{name}: {e}"))?;
    let status = result.status;
    let out = String::from_utf8_lossy(&result.stdout).into_owned();
    let err = String::from_utf8_lossy(&result.stderr);
    let outdated = matches!(name, "npm" | "pnpm")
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
        Android => android::list(false),
        Ollama => ollama::list(),
        Mise => mise::list(),
        Pnpm => pnpm::list(),
        Pip => Err("invalid".into()),
        Pipx => python::tools(&read("pipx", &["list", "--json"])?),
        Go => go::list(),
        Dart => dart::list(),
        Uvx => uvx::list(),
        Rustup => rustup::list(),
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
        Bunx => bunx::list(),
        Npm => parse::npm(&read("npm", &["list", "--global", "--depth=0", "--json"])?),
        Bun => Ok(parse::bun(&read("bun", &["pm", "ls", "-g"])?)),
        Mas => parse::apps(&read("mas", &["list", "--json"])?),
        Skills => parse::skills(&storage::home().map_err(|e| e.to_string())?),
    }
}
fn check(manager: Manager, items: &mut [Item]) -> Result<(), String> {
    let output = match manager {
        Android | Ollama => return Ok(()),
        Mise => return mise::check(items),
        Pnpm => return pnpm::check(items),
        Pip => return Err("invalid".into()),
        Go | Dart | Pipx => {
            let mut missed = Vec::new();
            for item in items.iter_mut().filter(|item| item.upgradable) {
                let result = if manager == Go {
                    go::check(item)
                } else if manager == Pipx {
                    python::check_tool(item)
                } else {
                    dart::check(item)
                };
                match result {
                    Ok(latest) => item.latest = latest,
                    Err(_) => missed.push(item.name.as_str()),
                }
            }
            return if missed.is_empty() {
                Ok(())
            } else {
                Err(format!("unchecked: {}", missed.join(", ")))
            };
        }
        Rustup => return rustup::check(items),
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
        Npx | Bunx => return npx::check(items, manager),
        Uvx => return uvx::check(items),
        Npm => read("npm", &["outdated", "-g", "--json"])?,
        Bun => read("bun", &["outdated", "-g"])?,
        Mas => read("mas", &["outdated", "--inaccurate"])?,
        Skills => return Ok(()),
    };
    parse::updates(manager, items, &output)
}
#[tauri::command]
pub(crate) async fn inventory_global(
    manager: Manager,
    updates: bool,
    python: Option<String>,
) -> Result<Inventory, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if manager == Pip {
            return python::inventory(python.as_deref(), updates);
        }
        let mut items = if manager == Android && updates {
            android::list(true)?
        } else {
            list(manager)?
        };
        items.sort_by_cached_key(|p| p.name.to_lowercase());
        let notice = if updates && !items.is_empty() {
            check(manager, &mut items).err().unwrap_or_default()
        } else {
            String::new()
        };
        Ok(Inventory {
            items,
            notice,
            python: None,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
fn store_plan(op: &str, id: &str, existing: bool) -> Result<String, String> {
    if !numeric(id) || id.starts_with('0') {
        return Err("invalid".into());
    }
    match (op, existing) {
        ("install", false) => Ok(format!("mas install {id}")),
        ("upgrade", true) => Ok(format!("mas update {id}")),
        _ => Err("stale".into()),
    }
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

pub(crate) fn part(s: &str) -> bool {
    s.len() <= 180
        && s.starts_with(|c: char| c.is_ascii_alphanumeric())
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}
fn valid(m: Manager, s: &str) -> bool {
    part(s)
        || matches!(m, Npm | Bun | Pnpm)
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
    if m == Dart {
        return dart::plan(op, id);
    }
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
        || matches!(m, Npm | Bun | Pnpm)
            && matches!(id, "npm" | "node" | "bun" | "bunx" | "corepack" | "npx")
        || m == Pnpm && id == "pnpm"
        || m == Skills && matches!(id, "all" | "*")
    {
        return Err("invalid".into());
    }
    let prefix = match (m, op) {
        (Pipx, "install") => "pipx install",
        (Pipx, "upgrade") => "pipx upgrade",
        (Pipx, "remove") => "pipx uninstall",
        (Cargo, "install") => "cargo install --locked",
        (Cargo, "upgrade") => "cargo install-update",
        (Cargo, "remove") => "cargo uninstall",
        (Uv, "install") => "uv tool install",
        (Uv, "upgrade") => "uv tool upgrade",
        (Uv, "remove") => "uv tool uninstall",
        (Pnpm, "install") => "pnpm add -g",
        (Pnpm, "upgrade") => "pnpm update -g --latest",
        (Pnpm, "remove") => "pnpm remove -g",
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

fn verify_upgrade(items: &[Item], id: &str, versions: Option<&[String; 2]>) -> Result<(), String> {
    let [current, latest] = versions.ok_or("stale")?;
    if !current.is_empty()
        && items
            .iter()
            .any(|row| row.id == id && row.current == *current && row.latest == *latest)
    {
        Ok(())
    } else {
        Err("stale".into())
    }
}

#[tauri::command]
pub(crate) async fn global_action(
    manager: Manager,
    op: String,
    id: String,
    confirmed: Option<String>,
    python: Option<String>,
    versions: Option<[String; 2]>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let expected = if op == "upgrade"
            && confirmed.is_some()
            && matches!(manager, Mas | Android | Pip | Go | Pnpm | Pipx | Dart)
        {
            Some(versions.as_ref().ok_or("stale")?)
        } else {
            None
        };
        if op == "remove" && confirmed.is_some() {
            crate::auth::check("removal")?;
        }
        if manager == Mas {
            let mut items = list(Mas)?;
            let display = store_plan(&op, &id, items.iter().any(|p| p.id == id))?;
            if op == "upgrade" {
                check(Mas, &mut items)?;
                if expected.is_some() {
                    verify_upgrade(&items, &id, expected)?;
                }
                if !items.iter().any(|p| p.id == id && !p.latest.is_empty()) {
                    return Err("stale".into());
                }
            } else if !parse::apps(&read("mas", &["lookup", "--json", &id])?)?
                .iter()
                .any(|p| p.id == id)
            {
                return Err("stale".into());
            }
            let mut cmd = program("mas")?;
            cmd.args(display.split_ascii_whitespace().skip(1));
            return execute(cmd, display, confirmed);
        }
        if manager == Rustup {
            return rustup::action(&op, &id, confirmed);
        }
        if manager == Ollama {
            return ollama::action(&op, &id, confirmed.as_deref());
        }
        if manager == Android {
            return android::action(&op, &id, confirmed.as_deref(), expected);
        }
        if manager == Mise {
            let display = mise::plan(&op, &id)?;
            let mut cmd = program("mise")?;
            cmd.args(display.split_ascii_whitespace().skip(1));
            return execute(cmd, display, confirmed);
        }
        if manager == Uvx {
            return uvx::action(&op, &id, confirmed.as_deref());
        }
        if manager == Npx {
            return npx::action(&op, &id, confirmed.as_deref());
        }
        if manager == Pip {
            let (display, cmd) =
                python::action(python.as_deref().ok_or("invalid")?, &op, &id, expected)?;
            return execute(cmd, display, confirmed);
        }
        if manager == Go {
            let (display, cmd) = go::action(&op, &id, expected)?;
            return execute(cmd, display, confirmed);
        }
        let display = plan(manager, &op, &id)?;
        if matches!(manager, Pipx | Pnpm)
            && op == "install"
            && list(manager)?.iter().any(|p| p.id == id)
        {
            return Err("stale".into());
        }
        if manager == Dart
            && op == "install"
            && (!dart::catalog(&id)?.managed || list(Dart)?.iter().any(|p| p.id == id))
        {
            return Err("stale".into());
        }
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
        if op != "install" && op != "check" {
            let mut item = list(manager)?
                .into_iter()
                .find(|p| p.id == id && p.managed && (op != "upgrade" || p.upgradable))
                .ok_or("stale")?;
            if let Some(pair) = expected {
                if !pair[1].is_empty() {
                    check(manager, std::slice::from_mut(&mut item))?;
                }
                verify_upgrade(&[item], &id, expected)?;
            }
        }
        execute(cmd, display, confirmed)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn execute(mut cmd: Command, display: String, confirmed: Option<String>) -> Result<String, String> {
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
        || q.len()
            > if matches!(manager, Go | Android) {
                256
            } else {
                96
            }
        || q.starts_with('-')
        || !q
            .chars()
            .all(|c| c.is_alphanumeric() || " _-@./".contains(c) || manager == Android && c == ';')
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
    fn queued_upgrades_require_the_reviewed_versions() {
        let items = [Item {
            id: "tool".into(),
            current: "1".into(),
            latest: "2".into(),
            ..Item::default()
        }];
        let verify = |current: &str, latest: &str| {
            verify_upgrade(&items, "tool", Some(&[current.into(), latest.into()]))
        };
        assert!(verify("1", "2").is_ok());
        assert!(verify("0", "2").is_err());
        assert!(verify("1", "3").is_err());
        assert!(verify_upgrade(&items, "tool", None).is_err());
    }
    #[test]
    fn store_operations_are_scoped() {
        assert_eq!(store_plan("upgrade", "42", true).unwrap(), "mas update 42");
        assert_eq!(
            store_plan("install", "42", false).unwrap(),
            "mas install 42"
        );
        for (op, id, existing) in [
            ("install", "42", true),
            ("remove", "42", true),
            ("upgrade", "42", false),
            ("install", "-1", false),
            ("install", "1 2", false),
            ("install", "0", false),
        ] {
            assert!(store_plan(op, id, existing).is_err());
        }
    }
    #[test]
    fn missing_cli_returns_diagnostic_before_spawn() {
        assert_eq!(
            program("toolatlas-test-unavailable-cli").unwrap_err(),
            "CLI: toolatlas-test-unavailable-cli"
        );
    }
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
    fn pipx_commands_target_one_environment() {
        assert_eq!(plan(Pipx, "install", "ruff").unwrap(), "pipx install ruff");
        assert_eq!(plan(Pipx, "upgrade", "ruff").unwrap(), "pipx upgrade ruff");
        assert_eq!(plan(Pipx, "remove", "ruff").unwrap(), "pipx uninstall ruff");
        for id in ["--all", "tool;cmd", "../local", "a b"] {
            assert!(plan(Pipx, "install", id).is_err());
        }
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
