use super::*;
pub(super) fn tap_packages(taps: &[Value], cask: bool) -> Vec<String> {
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

pub(super) fn catalog_package(id: &str, cask: bool) -> Package {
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
        requested: None,
        lifecycle: None,
        reason: None,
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
        auto_updates: false,
        pinned: false,
        linked: false,
        cleanup: Vec::new(),
        dependencies: Vec::new(),
    }
}

pub(super) fn replace_tap(cache: &mut Vec<Package>, repo: &Value) -> Vec<Package> {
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
    preview: Option<bool>,
) -> Result<Inventory, String> {
    // A names-only preview must never replace the inventory used for writes.
    let preview = catalog && preview == Some(true);
    let store = if preview {
        Store::default()
    } else {
        store.inner().clone()
    };
    tauri::async_runtime::spawn_blocking(move || {
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        let mut warnings = String::new();
        let reuse = preview || (catalog && reuse == Some(true) && !cache.is_empty());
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
                let mut installed =
                    parse(&run(&["info", "--installed", "--json=v2"], &mut warnings)?)?;
                if let Err(error) = check_auto_updates(&mut installed, &mut warnings, run) {
                    warnings.push_str(&format!("\nbrew outdated --greedy-auto-updates: {error}"));
                }
                installed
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
        if !preview {
            cache.clone_from(&packages);
        }
        Ok((packages, warnings, repositories))
    })
    .await
    .map_err(|e| e.to_string())?
}
