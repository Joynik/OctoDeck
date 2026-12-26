mod app_version;
#[cfg(test)]
use app_version::newer_release;
mod package;
pub(crate) mod remote;
pub(crate) use package::{Package, github_repository};
pub(crate) mod inventory;
#[cfg(test)]
use inventory::catalog_package;
use inventory::{replace_tap, tap_packages};
pub(crate) mod catalog;
pub(crate) mod journal;
pub(crate) mod managers;
pub(crate) mod provider;
pub(crate) mod service;
pub(crate) mod tools;
pub(crate) mod versions;
use serde::Serialize;
use serde_json::Value;
use std::{
    path::Path,
    process::Command,
    sync::{Arc, Mutex},
};
pub(crate) const BREW: &str = "/opt/homebrew/bin/brew";

#[derive(Default, Clone)]
pub(crate) struct Store(Arc<Mutex<Vec<Package>>>);

impl Store {
    pub(crate) fn invalidate(&self) -> Result<(), String> {
        self.0.try_lock().map_err(|_| "busy")?.clear();
        Ok(())
    }
    pub(crate) fn installed_locations(&self, cask: bool) -> Option<Vec<std::path::PathBuf>> {
        let items = self.0.try_lock().ok()?;
        if items.is_empty() {
            return None;
        }
        Some(
            items
                .iter()
                .filter(|p| p.cask == cask && !p.current.is_empty())
                .filter_map(|p| p.location.as_deref().map(Into::into))
                .collect(),
        )
    }
}
fn run(args: &[&str], warnings: &mut String) -> Result<String, String> {
    let dir = app_directory(args)?;
    let mut expanded = args.to_vec();
    if let Some(ref arg) = dir {
        expanded.insert(1, arg);
    }
    run_exact(&expanded, warnings)
}
fn app_directory(args: &[&str]) -> Result<Option<String>, String> {
    if matches!(args.first(), Some(&("install" | "reinstall")))
        && args.contains(&"--cask")
        && !args.iter().any(|v| v.starts_with("--appdir="))
    {
        return Ok(
            crate::local_paths::resolve("appdir")?.map(|dir| format!("--appdir={}", dir.display()))
        );
    }
    Ok(None)
}
fn run_exact(args: &[&str], warnings: &mut String) -> Result<String, String> {
    let brew = crate::local_paths::brew()?;
    if !brew.is_file() {
        return Err("missing".into());
    }
    let mut command = Command::new(brew);
    if args.contains(&"--skip-link") {
        command.env("HOMEBREW_NO_INSTALL_CLEANUP", "1");
    }
    if args.first() == Some(&"uninstall") {
        command.env("HOMEBREW_NO_AUTOREMOVE", "1");
    }
    command
        .args(args)
        .env("HOMEBREW_NO_AUTO_UPDATE", "1")
        .env("HOMEBREW_NO_ANALYTICS", "1");
    let out = journal::execute(&mut command, args).map_err(|e| e.to_string())?;
    if !out.status.success() {
        let msg = format!(
            "{}\n{}",
            String::from_utf8_lossy(&out.stderr),
            String::from_utf8_lossy(&out.stdout)
        );
        return Err(msg.trim().chars().take(10000).collect());
    }
    warnings.extend(String::from_utf8_lossy(&out.stderr).chars().take(2000));
    String::from_utf8(out.stdout).map_err(|e| e.to_string())
}

fn parse(json: &str) -> Result<Vec<Package>, String> {
    let data: Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let mut packages = Vec::new();
    for (key, cask) in [("formulae", false), ("casks", true)] {
        for item in data[key].as_array().ok_or("format")? {
            packages.push(Package::parse(item, cask)?)
        }
    }
    Ok(packages)
}

fn valid(id: &str) -> bool {
    !id.is_empty()
        && id.split('/').all(|s| {
            !s.is_empty()
                && !s.starts_with(['-', '.'])
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"@+._-".contains(&b))
        })
}

fn lookup(packages: &[Package], id: &str, cask: bool) -> Result<Package, String> {
    packages
        .iter()
        .find(|p| p.id == id && p.cask == cask && valid(id))
        .cloned()
        .ok_or_else(|| "stale".into())
}

fn check_auto_updates(
    rows: &mut [Package],
    warnings: &mut String,
    query: impl FnOnce(&[&str], &mut String) -> Result<String, String>,
) -> Result<(), String> {
    let candidates: Vec<_> = rows
        .iter_mut()
        .filter_map(|p| {
            (app_version::reconcile(p)
                && !p.outdated
                && !p.latest.is_empty()
                && p.latest != "latest"
                && p.current != p.latest)
                .then_some(p)
        })
        .collect();
    if candidates.is_empty() {
        return Ok(());
    }
    let result = query(
        &["outdated", "--cask", "--greedy-auto-updates", "--json=v2"],
        warnings,
    )?;
    let data: Value = serde_json::from_str(&result).map_err(|_| "format")?;
    let updates = data["casks"].as_array().ok_or("format")?;
    for p in candidates {
        let name = p.id.rsplit('/').next().unwrap_or_default();
        p.outdated = updates.iter().any(|item| {
            item["name"] == name
                && item["current_version"] == p.latest
                && item["installed_versions"][0] == p.current
        });
        p.possible_update &= !p.outdated;
    }
    Ok(())
}

fn inspect(package: &Package) -> Result<Package, String> {
    let json = run(
        &["info", "--json=v2", package.flag(), &package.id],
        &mut String::new(),
    )?;
    let mut rows = parse(&json)?;
    check_auto_updates(&mut rows, &mut String::new(), run)?;
    lookup(&rows, &package.id, package.cask)
}

#[tauri::command]
pub(crate) async fn details(
    store: tauri::State<'_, Store>,
    id: String,
    cask: bool,
) -> Result<Package, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let package = {
            let cache = store.0.try_lock().map_err(|_| "busy")?;
            lookup(&cache, &id, cask)?
        };
        inspect(&package)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn install_args(p: &Package, reinstall: bool) -> Result<Vec<String>, String> {
    let verb = p.action().ok_or("stale")?;
    let verb = if reinstall && p.cask && verb == "upgrade" {
        "reinstall"
    } else {
        verb
    };
    let mut args = vec![verb.to_owned()];
    if let Some(dir) = app_directory(&[verb, p.flag()])? {
        args.push(dir);
    }
    args.push(p.flag().into());
    if verb == "upgrade" && p.auto_updates {
        args.push("--greedy-auto-updates".into());
    }
    args.push(p.id.clone());
    Ok(args)
}
fn display_plan(args: &[String]) -> String {
    format!(
        "brew {}",
        args.iter()
            .map(|s| if s.starts_with("--appdir=") {
                format!("{s:?}")
            } else {
                s.clone()
            })
            .collect::<Vec<_>>()
            .join(" ")
    )
}
#[tauri::command]
pub(crate) fn preview_brew_upgrades(
    store: tauri::State<'_, Store>,
    ids: Vec<UpgradeTarget>,
    reinstall: bool,
) -> Result<Vec<String>, String> {
    let cache = store.0.try_lock().map_err(|_| "busy")?;
    ids.iter()
        .map(|(id, cask, current, latest)| {
            let p = lookup(&cache, id, *cask)?;
            if p.action() != Some("upgrade") || p.current != *current || p.latest != *latest {
                return Err("stale".into());
            }
            Ok(display_plan(&install_args(&p, reinstall)?))
        })
        .collect()
}
fn apply(
    p: &Package,
    install: bool,
    reinstall: bool,
    confirmed: Option<&str>,
) -> Result<(), String> {
    let verb = p.action().ok_or("stale")?;
    let actual = inspect(p)?;
    if (verb == "install") != install
        || actual.app_version != p.app_version
        || actual.current != p.current
        || actual.action() != Some(verb)
        || (!p.latest.is_empty() && actual.latest != p.latest)
    {
        return Err("stale".into());
    }
    let args = install_args(&actual, reinstall)?;
    if confirmed.is_some_and(|line| line != display_plan(&args)) {
        return Err("stale".into());
    }
    run_exact(
        &args.iter().map(String::as_str).collect::<Vec<_>>(),
        &mut String::new(),
    )
    .map(|_| ())
}

type UpgradeTarget = (String, bool, String, String);
type Outcomes = Vec<(String, bool, Option<String>)>;
fn upgrades(
    cache: &[Package],
    ids: &[UpgradeTarget],
    mut perform: impl FnMut(&Package) -> Result<(), String>,
) -> Result<Outcomes, String> {
    let mut seen = std::collections::HashSet::new();
    let mut plan = Vec::new();
    for (id, cask, current, latest) in ids {
        let p = lookup(cache, id, *cask)?;
        if &p.current != current
            || &p.latest != latest
            || p.action() != Some("upgrade")
            || !seen.insert((id, cask))
        {
            return Err("stale".into());
        }
        plan.push(p);
    }
    let _progress = journal::Batch::begin(plan.len());
    Ok(plan
        .into_iter()
        .map(|p| {
            journal::advance();
            let failure = perform(&p).err();
            (p.id, p.cask, failure)
        })
        .collect())
}

#[tauri::command]
pub(crate) async fn upgrade_selected(
    store: tauri::State<'_, Store>,
    ids: Vec<UpgradeTarget>,
    reinstall: Option<bool>,
    confirmed: Vec<String>,
) -> Result<Outcomes, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::auth::check("batch")?;
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        if ids.len() != confirmed.len() {
            return Err("stale".into());
        }
        let mut plans = confirmed.iter();
        let results = upgrades(&cache, &ids, |p| {
            apply(
                p,
                false,
                reinstall == Some(true),
                Some(plans.next().ok_or("stale")?),
            )
        })?;
        cache.clear();
        Ok(results)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn change(
    store: tauri::State<'_, Store>,
    id: String,
    cask: bool,
    install: bool,
    expected: String,
    reinstall: Option<bool>,
    latest: String,
) -> Result<(), String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        let mut p = lookup(&cache, &id, cask)?;
        if p.current != expected
            || (!p.latest.is_empty() && !latest.is_empty() && p.latest != latest)
        {
            return Err("stale".into());
        }
        if p.latest.is_empty() {
            p.latest = latest;
        }
        let result = apply(&p, install, reinstall == Some(true), None);
        cache.clear();
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(serde::Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Action {
    Pin,
    Unpin,
    Reinstall,
    Uninstall,
    Purge,
}

impl Action {
    fn verb(self, p: &Package) -> Result<&'static str, String> {
        if p.current.is_empty() {
            return Err("stale".into());
        }
        match (self, p.pinned) {
            (Self::Pin, false) => Ok("pin"),
            (Self::Unpin, true) => Ok("unpin"),
            (Self::Reinstall, false) => Ok("reinstall"),
            (Self::Uninstall | Self::Purge, false) => Ok("uninstall"),
            _ => Err("stale".into()),
        }
    }
}

fn removal_args(p: &Package, action: Action) -> Vec<&str> {
    let mut args = vec!["uninstall", p.flag()];
    if action == Action::Purge {
        args.push(if p.cask { "--zap" } else { "--force" });
    }
    args.push(&p.id);
    args
}

fn removal_plan(p: &Package, action: Action) -> Result<String, String> {
    let mut warnings = String::new();
    let mut args = removal_args(p, action);
    let mut plan = format!("brew {}\n", args.join(" "));
    if action == Action::Purge && p.cask {
        if p.cleanup.is_empty() {
            return Err("noZap".into());
        }
        plan.push_str(&serde_json::to_string_pretty(&p.cleanup).map_err(|e| e.to_string())?);
        plan.push('\n');
    }
    args.insert(1, "--dry-run");
    let preview = run(&args, &mut warnings)?;
    Ok(format!("{plan}{warnings}{preview}").trim().to_owned())
}

fn manage_checked(
    p: &Package,
    actual: &Package,
    action: Action,
    confirmed: Option<&str>,
    preview: impl FnOnce(&Package) -> Result<String, String>,
    execute: impl FnOnce(&[&str]) -> Result<String, String>,
) -> Result<Option<String>, String> {
    let verb = action.verb(p)?;
    if action == Action::Reinstall
        && (p.possible_update || confirmed.is_some())
        && (!actual.possible_update || confirmed != Some(actual.latest.as_str()))
    {
        return Err("stale".into());
    }
    if actual.id != p.id
        || actual.cask != p.cask
        || actual.app_version != p.app_version
        || actual.current != p.current
        || actual.pinned != p.pinned
        || (action == Action::Reinstall && actual.latest != p.latest)
    {
        return Err("stale".into());
    }
    if matches!(action, Action::Uninstall | Action::Purge) {
        let plan = preview(actual)?;
        match confirmed {
            None => return Ok(Some(plan)),
            Some(expected) if expected != plan => return Err("stale".into()),
            _ => {}
        }
        execute(&removal_args(actual, action))?;
    } else {
        execute(&[verb, p.flag(), &p.id])?;
    }
    Ok(None)
}

#[tauri::command]
pub(crate) async fn manage(
    store: tauri::State<'_, Store>,
    id: String,
    cask: bool,
    action: Action,
    expected: String,
    confirmed: Option<String>,
) -> Result<Option<String>, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if confirmed.is_some() && matches!(action, Action::Uninstall | Action::Purge) {
            crate::auth::check("removal")?;
        }
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        let p = lookup(&cache, &id, cask)?;
        if p.current != expected {
            return Err("stale".into());
        }
        let actual = inspect(&p)?;
        let outcome = manage_checked(
            &p,
            &actual,
            action,
            confirmed.as_deref(),
            |p| removal_plan(p, action),
            |args| {
                cache.clear();
                run(args, &mut String::new())
            },
        )?;
        drop(cache);
        if matches!(action, Action::Pin | Action::Unpin)
            && inspect(&p)?.pinned != (action == Action::Pin)
        {
            return Err("stale".into());
        }
        Ok(outcome)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn bootstrap() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
    if crate::local_paths::brew()?.exists() {
        return Err("stale".into());
    }
    const INSTALL: &str = r#"tell application "Terminal" to do script "/bin/bash -c \"$(/usr/bin/curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\"""#;
    let status = Command::new("/usr/bin/osascript")
        .args([
            "-e",
            INSTALL,
            "-e",
            r#"tell application "Terminal" to activate"#,
        ])
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("terminal".into())
    }
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn supplements_only_trusted_tap_names() {
        let taps = serde_json::json!([
            {"name":"a/b","trusted":true,"formulaNames":["foo","a/b/bar","c/d/baz","../bad"],"caskNames":["app"]},
            {"name":"c/d","trusted":false,"formulaNames":["skip"]}]);
        let taps = taps.as_array().unwrap();
        assert_eq!(tap_packages(taps, false), ["a/b/foo", "a/b/bar"]);
        assert_eq!(tap_packages(taps, true), ["a/b/app"]);
    }
    #[test]
    fn trusting_a_tap_only_replaces_its_uninstalled_entries() {
        let mut owned = catalog_package("a/b/owned", true);
        owned.current = "1".into();
        let mut cache = vec![owned, catalog_package("c/d/foo", true)];
        let mut repo = serde_json::json!({"name":"a/b","trusted":true,"caskNames":["owned","foo"]});
        let added = replace_tap(&mut cache, &repo);
        assert_eq!(added.len(), 1);
        assert_eq!(added[0].id, "a/b/foo");
        repo["trusted"] = Value::Bool(false);
        assert!(replace_tap(&mut cache, &repo).is_empty());
        assert_eq!(cache.len(), 2);
        assert_eq!(cache[0].current, "1");
        assert_eq!(cache[1].id, "c/d/foo");
    }
    #[test]
    fn separates_kinds_and_respects_pins() {
        let items=parse(r#"{"formulae":[{"full_name":"a","installed":[{"version":"1"}],"versions":{"stable":"2"},"revision":1,"outdated":true,"pinned":true}],"casks":[{"full_token":"a","name":["A"],"installed":"3","outdated":true}]}"#).unwrap();
        assert_eq!(items[0].action(), None);
        assert_eq!(items[0].latest, "2_1");
        assert_eq!(items[1].action(), Some("upgrade"));
        assert_eq!(items[1].current, "3");
    }
    #[test]
    fn distinguish_download_host_and_release_project() {
        let v = serde_json::json!({"full_token":"demo","url":"https://download.example.org/build.zip?token=abc","homepage":"https://github.com/demo/project/"});
        let p = Package::parse(&v, true).unwrap();
        assert_eq!(p.host.as_deref(), Some("download.example.org"));
        assert_eq!(p.repository.as_deref(), Some("demo/project"));
        assert!(
            github_repository(
                &tauri::Url::parse("https://github.com.example.org/foo/bar").unwrap()
            )
            .is_none()
        );
        assert_eq!(
            github_repository(
                &tauri::Url::parse("https://github.com/owner/name/releases/download/1/file")
                    .unwrap()
            )
            .as_deref(),
            Some("owner/name")
        );
    }
    #[test]
    fn rejects_options_and_paths() {
        assert!(valid("owner/tap/node@22"));
        for id in ["--force", "../bad", "/tmp/file", "a b"] {
            assert!(!valid(id))
        }
    }
    #[test]
    fn rejects_incomplete_inventory() {
        assert!(parse("{}").is_err())
    }

    #[test]
    fn uninstalled_cask_can_be_installed_only_from_its_own_source() {
        let list=parse(r#"{"formulae":[],"casks":[{"full_token":"owner/tap/widget","version":"2","installed":null}]}"#).unwrap();
        assert_eq!(
            lookup(&list, "owner/tap/widget", true).unwrap().action(),
            Some("install")
        );
        assert!(lookup(&list, "widget", true).is_err());
        assert!(lookup(&list, "owner/tap/widget", false).is_err());
    }

    #[test]
    fn possible_update_is_manual_only_and_rechecks_target() {
        let mut rows = parse(r#"{"formulae":[],"casks":[
            {"full_token":"android-studio","auto_updates":true,"installed":"2026.2.3.6,rabbit3","version":"2026.2.3.7,rabbit3-patch1"}
        ]}"#).unwrap();
        check_auto_updates(&mut rows, &mut String::new(), |_, _| {
            Ok(r#"{"casks":[]}"#.into())
        })
        .unwrap();
        let p = &rows[0];
        assert!(p.possible_update && !p.outdated);
        let target = (p.id.clone(), true, p.current.clone(), p.latest.clone());
        assert!(upgrades(&rows, &[target], |_| panic!("batch")).is_err());
        for version in [None, Some("changed")] {
            assert!(
                manage_checked(
                    p,
                    p,
                    Action::Reinstall,
                    version,
                    |_| unreachable!(),
                    |_| panic!("unconfirmed")
                )
                .is_err()
            );
        }
        manage_checked(
            p,
            p,
            Action::Reinstall,
            Some(&p.latest),
            |_| unreachable!(),
            |args| {
                assert_eq!(args, ["reinstall", "--cask", "android-studio"]);
                Ok(String::new())
            },
        )
        .unwrap();
        assert!(!newer_release("3.10", "3.9"));
        assert!(!newer_release("2.0-beta", "2.1"));
        assert!(!newer_release("2.0", "2.0.0"));
        assert!(newer_release("3.9", "3.10"));
    }

    #[test]
    fn self_updating_casks_require_brew_confirmation_and_respect_pins() {
        let mut rows=parse(r#"{"formulae":[],"casks":[
          {"full_token":"other/tap/editor","auto_updates":true,"installed":"1","version":"2","pinned":true},
          {"full_token":"current","auto_updates":true,"installed":"1","version":"2"},
          {"full_token":"regular","installed":"1","version":"2"}
        ]}"#).unwrap();
        check_auto_updates(&mut rows,&mut String::new(),|args,_|{
            assert_eq!(args,["outdated","--cask","--greedy-auto-updates","--json=v2"]);
            Ok(r#"{"casks":[{"name":"editor","current_version":"2","installed_versions":["1"]},{"name":"regular","current_version":"2","installed_versions":["1"]}]}"#.into())
        }).unwrap();
        assert!(rows[0].outdated);
        assert_eq!(rows[0].action(), None);
        assert!(!rows[1].outdated && !rows[2].outdated);
        check_auto_updates(&mut rows[2..], &mut String::new(), |_, _| {
            panic!("unexpected query")
        })
        .unwrap();
    }

    #[test]
    #[ignore = "requires local Homebrew"]
    fn read_installed_packages_and_details() {
        let list = parse(&run(&["info", "--installed", "--json=v2"], &mut String::new()).unwrap())
            .unwrap();
        for cask in [false, true] {
            let entries: Vec<_> = list.iter().filter(|p| p.cask == cask).collect();
            println!("cask={cask}: {}", entries.len());
            assert!(entries.iter().all(|p| !p.current.is_empty()));
            if let Some(p) = entries.first() {
                assert_eq!(inspect(p).unwrap().current, p.current)
            }
        }
    }

    #[test]
    fn batch_validates_before_changes_and_reports_independent_failures() {
        let entries=parse(r#"{"formulae":[{"full_name":"pkg","installed":[{"version":"1"}],"outdated":true}],"casks":[{"full_token":"pkg","installed":"1","outdated":true},{"full_token":"locked","installed":"1","outdated":true,"pinned":true}]}"#).unwrap();
        let formula = ("pkg".to_string(), false, "1".into(), String::new());
        let cask = ("pkg".to_string(), true, "1".into(), String::new());
        for invalid in [
            formula.clone(),
            ("locked".into(), true, "1".into(), String::new()),
            ("missing".into(), false, "1".into(), String::new()),
            ("pkg".into(), true, "0".into(), String::new()),
            ("pkg".into(), true, "1".into(), "2".into()),
        ] {
            assert!(
                upgrades(&entries, &[formula.clone(), invalid], |_| panic!(
                    "unexpected mutation"
                ))
                .is_err()
            );
        }
        let result = upgrades(&entries, &[formula, cask], |p| {
            if p.cask { Ok(()) } else { Err("failed".into()) }
        })
        .unwrap();
        assert_eq!(
            result,
            vec![
                ("pkg".into(), false, Some("failed".into())),
                ("pkg".into(), true, None)
            ]
        );
    }

    fn example() -> Package {
        Package::parse(
            &serde_json::json!({"full_token":"demo","installed":"1","version":"2",
            "depends_on":{"formula":["foo"],"cask":["bar"],"macos":{"min":"15"}}}),
            true,
        )
        .unwrap()
    }
    #[test]
    fn dependencies_distinguish_formulae_from_casks_and_platform_requirements() {
        assert_eq!(
            example().dependencies,
            vec![("foo".into(), false), ("bar".into(), true)]
        );
        let formula = Package::parse(
            &serde_json::json!({"full_name":"tool","dependencies":["foo"]}),
            false,
        )
        .unwrap();
        assert_eq!(formula.dependencies, vec![("foo".into(), false)]);
    }
    #[test]
    fn purge_is_type_specific_and_requires_confirmation() {
        let mut p = example();
        assert_eq!(removal_plan(&p, Action::Purge), Err("noZap".into()));
        for cask in [true, false] {
            p.cask = cask;
            let expected = if cask {
                ["uninstall", "--cask", "--zap", "demo"]
            } else {
                ["uninstall", "--formula", "--force", "demo"]
            };
            let preview = |_: &Package| Ok("purge".to_owned());
            let never = |_: &[&str]| panic!("unexpected execution");
            assert_eq!(
                manage_checked(&p, &p, Action::Purge, None, preview, never),
                Ok(Some("purge".into()))
            );
            assert!(
                manage_checked(&p, &p, Action::Purge, Some("ordinary"), preview, never).is_err()
            );
            manage_checked(&p, &p, Action::Purge, Some("purge"), preview, |args| {
                assert_eq!(args, expected);
                Ok(String::new())
            })
            .unwrap();
        }
    }
    #[test]
    fn removal_needs_a_matching_preview() {
        let p = example();
        let preview = |_: &Package| Ok("plan".to_string());
        let never = |_: &[&str]| panic!("unexpected removal");
        assert_eq!(
            manage_checked(&p, &p, Action::Uninstall, None, preview, never),
            Ok(Some("plan".into()))
        );
        assert!(manage_checked(&p, &p, Action::Uninstall, Some("other"), preview, never).is_err());
        let mut called = false;
        manage_checked(&p, &p, Action::Uninstall, Some("plan"), preview, |args| {
            assert_eq!(args, ["uninstall", "--cask", "demo"]);
            called = true;
            Ok(String::new())
        })
        .unwrap();
        assert!(called);
    }
    #[test]
    fn maintenance_rejects_changed_version_and_protects_pinned_packages() {
        let mut p = example();
        assert_eq!(Action::Pin.verb(&p).unwrap(), "pin");
        assert_eq!(Action::Reinstall.verb(&p).unwrap(), "reinstall");
        let mut actual = p.clone();
        actual.current = "3".into();
        assert!(
            manage_checked(
                &p,
                &actual,
                Action::Reinstall,
                None,
                |_| unreachable!(),
                |_| unreachable!()
            )
            .is_err()
        );
        p.pinned = true;
        assert_eq!(Action::Unpin.verb(&p).unwrap(), "unpin");
        assert!(Action::Reinstall.verb(&p).is_err());
        assert!(Action::Uninstall.verb(&p).is_err());
        p.current.clear();
        assert!(Action::Unpin.verb(&p).is_err());
    }
}
