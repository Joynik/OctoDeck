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
pub(crate) use python::interpreters;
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
    program_in(name, &dirs)
}

fn find_program(name: &str, dirs: &[PathBuf]) -> Result<Option<PathBuf>, String> {
    if let Some(manual) = crate::local_paths::resolve(name)? {
        return Ok(Some(manual));
    }
    Ok(dirs
        .iter()
        .map(|dir| dir.join(name))
        .find(|p| availability::executable(p)))
}

fn program_in(name: &str, dirs: &[PathBuf]) -> Result<Command, String> {
    let path = std::env::join_paths(dirs).map_err(|e| e.to_string())?;
    let exe = match find_program(name, dirs)? {
        Some(exe) => Some(exe),
        None if name == "dart" => {
            find_program("mise", dirs)?.and_then(|exe| mise::dart_path(&exe, &path))
        }
        None => None,
    }
    .ok_or_else(|| format!("CLI: {name}"))?;
    let mut cmd = Command::new(exe);
    cmd.current_dir("/")
        .env("PATH", path)
        .env("NO_COLOR", "1")
        .env("npm_config_update_notifier", "false");
    Ok(cmd)
}
pub(crate) fn detected_path(key: &str) -> Option<PathBuf> {
    let command = match key {
        "appdir" => return Some("/Applications".into()),
        "brew" => {
            return Some(PathBuf::from(crate::brew::BREW)).filter(|p| availability::executable(p));
        }
        "sdkmanager" => android::program().ok()?,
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
        Android => return Ok(()),
        Ollama => return ollama::check(items),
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
pub(crate) async fn resident_models() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let out = journal::query(&mut ollama::request("ps"), 4).map_err(|_| "ollamaOffline")?;
        if !out.status.success() {
            return Err("ollamaOffline".into());
        }
        let data: serde_json::Value = serde_json::from_slice(&out.stdout).map_err(|_| "format")?;
        data["models"]
            .as_array()
            .ok_or("format")?
            .iter()
            .map(|m| m["name"].as_str().map(str::to_owned).ok_or("format".into()))
            .collect()
    })
    .await
    .map_err(|e| e.to_string())?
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
fn upgrade_previews(
    manager: Manager,
    rows: &[Item],
    python: Option<&str>,
    targets: &[(String, String, String)],
) -> Result<Vec<String>, String> {
    let mut index = std::collections::HashMap::new();
    for p in rows {
        index
            .entry(&p.id)
            .and_modify(|value| *value = None)
            .or_insert(Some(p));
    }
    targets
        .iter()
        .map(|(id, current, latest)| {
            let item = index.get(id).copied().flatten().ok_or("stale")?;
            if item.current != *current
                || current.is_empty()
                || latest.is_empty()
                || (manager != Mas && (!item.managed || !item.upgradable))
                || (matches!(manager, Android | Mise) && item.latest != *latest)
            {
                return Err("stale".into());
            }
            match manager {
                Mas => store_plan("upgrade", id, true),
                Android => Ok(format!("sdkmanager --install \"{id}\"")),
                Mise => Ok(format!("mise install {}@{}", item.name, item.latest)),
                Pip => Ok(python::display(
                    python.ok_or("stale")?,
                    &python::args("upgrade", id, std::slice::from_ref(item))?,
                )),
                Go => Ok(format!("go install {id}@latest")),
                Uvx => uvx::plan("upgrade", id),
                Npx => npx::preview_upgrade(item),
                Rustup => Ok(format!(
                    "rustup {}",
                    rustup::args("upgrade", id, std::slice::from_ref(item))?.join(" ")
                )),
                Ollama => ollama::plan("upgrade", id),
                _ => plan(manager, "upgrade", id),
            }
        })
        .collect()
}
#[tauri::command]
pub(crate) async fn preview_global_upgrades(
    manager: Manager,
    python: Option<String>,
    targets: Vec<(String, String, String)>,
) -> Result<Vec<String>, String> {
    let data = inventory_global(manager, matches!(manager, Android | Mise), python.clone()).await?;
    if !data.notice.is_empty() {
        return Err(data.notice);
    }
    upgrade_previews(manager, &data.items, python.as_deref(), &targets)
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

struct Review<'a> {
    versions: &'a [String; 2],
    location: &'a [String; 3],
    upgrade: bool,
}
impl Review<'_> {
    fn needs_check(&self) -> bool {
        self.upgrade && !self.versions[1].is_empty()
    }
    fn verify(&self, rows: &[Item], id: &str) -> Result<(), String> {
        let mut matches = rows.iter().filter(|p| p.id == id);
        let p = matches.next().ok_or("stale")?;
        let [path, origin, detail] = self.location;
        if matches.next().is_some()
            || p.path != *path
            || p.origin != *origin
            || p.detail != *detail
            || p.current.is_empty()
            || p.current != self.versions[0]
        {
            return Err("stale".into());
        }
        if self.upgrade {
            verify_upgrade(rows, id, Some(self.versions))
        } else {
            Ok(())
        }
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
    location: Option<[String; 3]>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _operation =
            journal::Operation::begin(&format!("{manager:?}").to_ascii_lowercase(), &op, &id);
        let expected = if confirmed.is_some()
            && matches!(op.as_str(), "upgrade" | "remove")
            && manager != Ollama
        {
            Some(Review {
                versions: versions.as_ref().ok_or("stale")?,
                location: location.as_ref().ok_or("stale")?,
                upgrade: op == "upgrade",
            })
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
                if let Some(review) = &expected {
                    review.verify(&items, &id)?;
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
        if matches!(manager, Rustup | Mise | Uvx | Npx)
            && let Some(review) = &expected
        {
            let mut rows = list(manager)?;
            if review.needs_check() {
                check(manager, &mut rows)?;
            }
            review.verify(&rows, &id)?;
        }
        if manager == Rustup {
            return rustup::action(&op, &id, confirmed);
        }
        if manager == Ollama {
            if op == "upgrade"
                && confirmed.is_some()
                && let Some([_, target]) = &versions
                && !target.is_empty()
            {
                let mut rows = list(Ollama)?;
                rows.retain(|p| p.id == id);
                check(Ollama, &mut rows)?;
                if rows.first().is_none_or(|p| p.latest != *target) {
                    return Err("stale".into());
                }
            }
            return ollama::action(
                &op,
                &id,
                confirmed.as_deref(),
                versions.as_ref().map(|v| v[0].as_str()),
            );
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
            let mut items = list(manager)?;
            if let Some(review) = &expected {
                if review.needs_check() {
                    items.retain(|p| p.id == id);
                    if manager == Skills {
                        // skills check reports availability, not a target revision.
                        let output = read("npx", &["--yes", "skills@1.11.0", "check", "-g"])?;
                        if output.contains(&format!("↑ {id} has an update"))
                            && let Some(item) = items.first_mut()
                        {
                            item.latest = "↑".into();
                        }
                    } else {
                        check(manager, &mut items)?;
                    }
                }
                review.verify(&items, &id)?;
            }
            if !items
                .iter()
                .any(|p| p.id == id && p.managed && (op != "upgrade" || p.upgradable))
            {
                return Err("stale".into());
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
    fn reviewed_removals_and_upgrades_reject_replaced_installations() {
        let versions = ["1".into(), "2".into()];
        let location = ["/old".into(), "registry".into(), "".into()];
        let mut rows = [Item {
            id: "demo".into(),
            current: "1".into(),
            latest: "2".into(),
            path: "/old".into(),
            origin: "registry".into(),
            ..Item::default()
        }];
        for upgrade in [true, false] {
            let review = Review {
                versions: &versions,
                location: &location,
                upgrade,
            };
            assert!(review.verify(&rows, "demo").is_ok());
            rows[0].current = "3".into();
            assert!(review.verify(&rows, "demo").is_err());
            rows[0].current = "1".into();
            rows[0].path = "/new".into();
            assert!(review.verify(&rows, "demo").is_err());
            rows[0].path = "/old".into();
            rows[0].latest = "4".into();
            assert_eq!(review.verify(&rows, "demo").is_err(), upgrade);
            rows[0].latest = "2".into();
        }
    }
    #[test]
    fn a_single_inventory_plans_multiple_entries_and_rejects_ambiguous_or_stale_targets() {
        let mut rows =
            parse::npm(r#"{"dependencies":{"a":{"version":"1"},"b":{"version":"1"}}}"#).unwrap();
        let targets = ["b", "a"].map(|id| (id.to_string(), "1".to_string(), "2".to_string()));
        assert_eq!(
            upgrade_previews(Npm, &rows, None, &targets).unwrap(),
            ["npm update -g b", "npm update -g a"]
        );
        rows[0].current = "3".into();
        assert!(upgrade_previews(Npm, &rows, None, &targets).is_err());
        rows[0].id = "b".into();
        assert!(upgrade_previews(Npm, &rows, None, &targets[..1]).is_err());
    }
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
            program("octodeck-test-unavailable-cli").unwrap_err(),
            "CLI: octodeck-test-unavailable-cli"
        );
    }
    #[test]
    fn dart_discovery_without_mise_finds_standalone_dart() {
        use std::{fs, os::unix::fs::PermissionsExt};
        let bin = std::env::temp_dir().join(format!("octodeck-standalone-{}", std::process::id()));
        fs::create_dir(&bin).unwrap();
        let dart = bin.join("dart");
        fs::write(&dart, "#!/bin/sh\necho 'Dart SDK version: 3.14.4'\n").unwrap();
        fs::set_permissions(&dart, fs::Permissions::from_mode(0o700)).unwrap();
        let result = program_in("dart", std::slice::from_ref(&bin))
            .and_then(|mut cmd| cmd.arg("--version").output().map_err(|e| e.to_string()));
        fs::remove_file(dart).unwrap();
        fs::remove_dir(bin).unwrap();
        let output = result.unwrap();
        assert!(output.status.success());
        assert_eq!(output.stdout, b"Dart SDK version: 3.14.4\n");
    }
    #[test]
    fn dart_discovery_without_mise_or_dart_reports_only_missing_dart() {
        assert_eq!(program_in("dart", &[]).unwrap_err(), "CLI: dart");
    }
    #[test]
    fn dart_discovery_uses_mise_only_when_missing_from_gui_paths() {
        use std::{fs, os::unix::fs::PermissionsExt};
        let bin = std::env::temp_dir().join(format!("octodeck-mise-{}", std::process::id()));
        let dart = bin.join("Flutter SDK/bin/dart");
        let mise = bin.join("mise");
        fs::create_dir(&bin).unwrap();
        fs::create_dir_all(dart.parent().unwrap()).unwrap();
        fs::write(&dart, "#!/bin/sh\nexit 1\n").unwrap();
        fs::set_permissions(&dart, fs::Permissions::from_mode(0o700)).unwrap();
        fs::write(
            &mise,
            r#"#!/bin/sh
[ "$PWD" = / ] && [ "$*" = "which dart" ] && [ "$MISE_OFFLINE" = 1 ] || exit 1
echo "${0%/*}/Flutter SDK/bin/dart"
"#,
        )
        .unwrap();
        fs::set_permissions(&mise, fs::Permissions::from_mode(0o700)).unwrap();
        let dirs = std::slice::from_ref(&bin);
        let detected = program_in("dart", dirs);
        let direct = bin.join("dart");
        fs::copy(&dart, &direct).unwrap();
        let preferred = program_in("dart", dirs);
        fs::remove_file(&direct).unwrap();
        fs::remove_file(&dart).unwrap();
        let missing = program_in("dart", dirs);
        fs::write(&mise, "#!/bin/sh\necho /bin/sh\n").unwrap();
        let unrelated = program_in("dart", dirs);
        fs::remove_dir_all(&bin).unwrap();
        assert_eq!(detected.unwrap().get_program(), dart);
        assert_eq!(preferred.unwrap().get_program(), direct);
        assert_eq!(missing.unwrap_err(), "CLI: dart");
        assert_eq!(unrelated.unwrap_err(), "CLI: dart");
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
