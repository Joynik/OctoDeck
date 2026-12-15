pub(crate) mod catalog;
pub(crate) mod journal;
pub(crate) mod provider;
pub(crate) mod tools;
pub(crate) mod versions;
use serde::Serialize;
use serde_json::Value;
use std::{
    path::Path,
    process::Command,
    sync::{Arc, Mutex},
};
const BREW: &str = "/opt/homebrew/bin/brew";

#[derive(Clone, Debug, Serialize)]
pub(crate) struct Package {
    id: String,
    name: String,
    cask: bool,
    description: String,
    homepage: String,
    host: Option<String>,
    repository: Option<String>,
    location: Option<String>,
    current: String,
    latest: String,
    outdated: bool,
    pinned: bool,
    linked: bool,
    tap: String,
    dependency: bool,
    path: Option<String>,
    #[serde(skip)]
    cleanup: Vec<Value>,
    dependencies: Vec<(String, bool)>,
}

pub(crate) fn github_repository(url: &tauri::Url) -> Option<String> {
    if !matches!(
        url.host_str(),
        Some("github.com" | "www.github.com" | "codeload.github.com" | "api.github.com")
    ) {
        return None;
    }
    let mut parts = url.path_segments()?;
    if url.host_str() == Some("api.github.com") && parts.next()? != "repos" {
        return None;
    }
    let owner = parts.next()?;
    let name = parts.next()?.trim_end_matches(".git");
    let repo = format!("{owner}/{name}");
    valid(&repo).then_some(repo)
}

impl Package {
    fn parse(item: &Value, cask: bool) -> Result<Self, String> {
        let id = item[if cask { "full_token" } else { "full_name" }]
            .as_str()
            .ok_or("format")?;
        let current = if cask {
            item["installed"].as_str()
        } else {
            item["linked_keg"]
                .as_str()
                .or_else(|| item["installed"].as_array()?.last()?["version"].as_str())
        };
        let latest = if cask {
            item["version"].as_str()
        } else {
            item["versions"]["stable"].as_str()
        };
        let revision = item["revision"].as_u64().unwrap_or_default();
        let mut latest = latest.unwrap_or_default().to_owned();
        if revision > 0 && !latest.is_empty() {
            latest.push_str(&format!("_{revision}"))
        }
        let mut dependencies = Vec::new();
        let mut add = |values: &Value, kind: bool| {
            if let Some(list) = values.as_array() {
                for id in list.iter().filter_map(Value::as_str) {
                    dependencies.push((id.to_owned(), kind));
                }
            }
        };
        if cask {
            add(&item["depends_on"]["formula"], false);
            add(&item["depends_on"]["cask"], true);
        } else {
            add(&item["dependencies"], false);
        }
        let homepage = item["homepage"].as_str().unwrap_or_default();
        let url = if cask {
            &item["url"]
        } else {
            &item["urls"]["stable"]["url"]
        };
        let download = url.as_str().and_then(|s| tauri::Url::parse(s).ok());
        let host = download
            .as_ref()
            .and_then(tauri::Url::host_str)
            .map(String::from);
        let repository = download
            .as_ref()
            .and_then(github_repository)
            .or_else(|| github_repository(&tauri::Url::parse(homepage).ok()?));
        let location = current.and_then(|version| {
            if cask {
                return catalog::app_path(item);
            }
            let name = id.rsplit('/').next()?;
            if !valid(name)
                || version.is_empty()
                || version.starts_with('.')
                || version.contains('/')
            {
                return None;
            }
            let path = Path::new("/opt/homebrew/Cellar").join(name).join(version);
            path.is_dir().then(|| path.to_string_lossy().into_owned())
        });
        Ok(Self {
            cleanup: item["artifacts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|a| a.get("zap"))
                .filter(|a| !a.is_null())
                .cloned()
                .collect(),
            host,
            repository,
            location,
            dependencies,
            id: id.into(),
            name: if cask {
                item["name"][0].as_str()
            } else {
                item["name"].as_str()
            }
            .unwrap_or(id)
            .into(),
            cask,
            homepage: homepage.into(),
            description: item["desc"].as_str().unwrap_or_default().into(),
            current: current.unwrap_or_default().into(),
            latest,
            outdated: item["outdated"] == true,
            pinned: item["pinned"] == true,
            linked: !cask && item["linked_keg"].is_string(),
            dependency: !cask
                && item["installed"]
                    .as_array()
                    .and_then(|list| list.last())
                    .is_some_and(|v| v["installed_on_request"] == false),
            tap: item["tap"].as_str().unwrap_or_default().into(),
            path: catalog::app_path(item),
        })
    }
    fn flag(&self) -> &'static str {
        if self.cask { "--cask" } else { "--formula" }
    }
    fn action(&self) -> Option<&'static str> {
        if self.current.is_empty() {
            Some("install")
        } else if self.outdated && !self.pinned {
            Some("upgrade")
        } else {
            None
        }
    }
}

#[derive(Default, Clone)]
pub(crate) struct Store(Arc<Mutex<Vec<Package>>>);

fn run(args: &[&str], warnings: &mut String) -> Result<String, String> {
    if !Path::new(BREW).is_file() {
        return Err("missing".into());
    }
    let mut command = Command::new(BREW);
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

fn tap_packages(taps: &[Value], cask: bool) -> Vec<String> {
    let mut ids = Vec::new();
    let field = if cask { "caskNames" } else { "formulaNames" };
    for tap in taps {
        let Some(name) = tap["name"].as_str() else {
            continue;
        };
        if tap["trusted"] != true
            || matches!(name, "homebrew/core" | "homebrew/cask")
            || !valid(name)
            || name.split('/').count() != 2
        {
            continue;
        }
        let prefix = format!("{name}/");
        for token in tap[field]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
        {
            let short = token.strip_prefix(&prefix).unwrap_or(token);
            if valid(short) && !short.contains('/') {
                ids.push(format!("{prefix}{short}"));
            }
        }
    }
    ids
}

fn catalog_package(id: &str, cask: bool) -> Package {
    Package {
        tap: id
            .rsplit_once('/')
            .map(|(t, _)| t)
            .unwrap_or(if cask {
                "homebrew/cask"
            } else {
                "homebrew/core"
            })
            .into(),
        dependency: false,
        path: None,
        id: id.into(),
        name: id.into(),
        cask,
        homepage: String::new(),
        host: None,
        repository: None,
        location: None,
        description: String::new(),
        current: String::new(),
        latest: String::new(),
        outdated: false,
        pinned: false,
        linked: false,
        cleanup: Vec::new(),
        dependencies: Vec::new(),
    }
}

fn replace_tap(cache: &mut Vec<Package>, repo: &Value) -> Vec<Package> {
    let Some(name) = repo["name"].as_str() else {
        return vec![];
    };
    cache.retain(|p| p.tap != name || !p.current.is_empty());
    let mut added = Vec::new();
    for cask in [false, true] {
        let mut seen: std::collections::HashSet<_> = cache
            .iter()
            .filter(|p| p.cask == cask)
            .map(|p| p.id.clone())
            .collect();
        for id in tap_packages(std::slice::from_ref(repo), cask) {
            if seen.insert(id.clone()) {
                added.push(catalog_package(&id, cask));
            }
        }
    }
    cache.extend_from_slice(&added);
    added
}

type Inventory = (Vec<Package>, String, Option<Vec<Value>>);

#[tauri::command]
pub(crate) async fn load(
    store: tauri::State<'_, Store>,
    catalog: bool,
    reuse: Option<bool>,
) -> Result<Inventory, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        let mut warnings = String::new();
        let reuse = catalog && reuse == Some(true) && !cache.is_empty();
        let (mut packages, metadata) = std::thread::scope(|scope| {
            let catalog_task = catalog.then(|| {
                scope.spawn(|| {
                    let taps = tools::tap_list().ok();
                    let index = catalog::index().unwrap_or(Value::Null);
                    let mut notices = String::new();
                    let formulae = run(&["formulae"], &mut notices)?;
                    let casks = run(&["casks"], &mut notices)?;
                    Ok::<_, String>((taps, index, formulae, casks, notices))
                })
            });
            let packages = if reuse {
                cache
                    .iter()
                    .filter(|p| !p.current.is_empty())
                    .cloned()
                    .collect()
            } else {
                parse(&run(&["info", "--installed", "--json=v2"], &mut warnings)?)?
            };
            let metadata = catalog_task
                .map(|job| job.join().map_err(|_| "catalog")?)
                .transpose()?;
            Ok::<_, String>((packages, metadata))
        })?;
        let mut repositories = None;
        if let Some((taps, index, formulae, casks, notices)) = metadata {
            warnings.push_str(&notices);
            repositories = taps;
            for (names, cask) in [(formulae, false), (casks, true)] {
                let mut seen: std::collections::HashSet<_> = packages
                    .iter()
                    .filter(|p| p.cask == cask)
                    .map(|p| p.id.clone())
                    .collect();
                let extra = tap_packages(repositories.as_deref().unwrap_or_default(), cask);
                for id in names
                    .split_whitespace()
                    .chain(extra.iter().map(String::as_str))
                    .filter(|s| valid(s))
                {
                    if seen.insert(id.to_string()) {
                        let mut package = catalog_package(id, cask);
                        catalog::enrich(&mut package, &index);
                        packages.push(package);
                    }
                }
            }
        }
        packages.sort_by_cached_key(|x| x.name.to_lowercase());
        if !reuse && let Ok(dir) = crate::storage::root() {
            let rows: Vec<_> = packages.iter().filter(|p| !p.current.is_empty()).collect();
            let time = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis();
            if let Err(e) = crate::storage::write(
                &dir.join("cache/inventory.json"),
                &serde_json::json!({"time":time,"rows":rows}),
            ) {
                eprintln!("snapshot: {e}");
            }
        }
        cache.clone_from(&packages);
        Ok((packages, warnings, repositories))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn lookup(packages: &[Package], id: &str, cask: bool) -> Result<Package, String> {
    packages
        .iter()
        .find(|p| p.id == id && p.cask == cask && valid(id))
        .cloned()
        .ok_or_else(|| "stale".into())
}

fn inspect(package: &Package) -> Result<Package, String> {
    let json = run(
        &["info", "--json=v2", package.flag(), &package.id],
        &mut String::new(),
    )?;
    let rows = parse(&json)?;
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

fn apply(p: &Package, install: bool) -> Result<(), String> {
    let verb = p.action().ok_or("stale")?;
    let actual = inspect(p)?;
    if (verb == "install") != install
        || actual.current != p.current
        || actual.action() != Some(verb)
        || (!p.latest.is_empty() && actual.latest != p.latest)
    {
        return Err("stale".into());
    }
    run(&[verb, p.flag(), &p.id], &mut String::new()).map(|_| ())
}

type Outcomes = Vec<(String, bool, Option<String>)>;
fn upgrades(
    cache: &[Package],
    ids: &[(String, bool)],
    mut perform: impl FnMut(&Package) -> Result<(), String>,
) -> Result<Outcomes, String> {
    let mut seen = std::collections::HashSet::new();
    let mut plan = Vec::new();
    for (id, cask) in ids {
        let p = lookup(cache, id, *cask)?;
        if p.action() != Some("upgrade") || !seen.insert((id, cask)) {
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
    ids: Vec<(String, bool)>,
) -> Result<Outcomes, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        let results = upgrades(&cache, &ids, |p| apply(p, false))?;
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
) -> Result<(), String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        let p = lookup(&cache, &id, cask)?;
        let result = apply(&p, install);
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
    if actual.id != p.id
        || actual.cask != p.cask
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
    confirmed: Option<String>,
) -> Result<Option<String>, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        let p = lookup(&cache, &id, cask)?;
        let actual = inspect(&p)?;
        manage_checked(
            &p,
            &actual,
            action,
            confirmed.as_deref(),
            |p| removal_plan(p, action),
            |args| {
                cache.clear();
                run(args, &mut String::new())
            },
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) fn bootstrap() -> Result<(), String> {
    if Path::new(BREW).exists() {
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
        let formula = ("pkg".to_string(), false);
        let cask = ("pkg".to_string(), true);
        for invalid in [
            formula.clone(),
            ("locked".into(), true),
            ("missing".into(), false),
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
