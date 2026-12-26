use super::*;
use std::{fs, path::PathBuf};

pub(super) fn index() -> Option<Value> {
    let root = run(&["--cache"], &mut String::new()).ok()?;
    let path = fs::read_dir(Path::new(root.trim()).join("api/internal"))
        .ok()?
        .flatten()
        .filter(|f| {
            let name = f.file_name();
            let s = name.to_string_lossy();
            s.starts_with("packages.arm64_") && s.ends_with(".jws.json.payload")
        })
        .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())?
        .path();
    let bytes = fs::read(path).ok()?;
    let (_, body) = bytes.split_at(bytes.iter().position(|&b| b == b'\n')?);
    serde_json::from_slice(body).ok()
}
fn installed_path(name: &str) -> PathBuf {
    let default = Path::new("/Applications").join(name);
    if default.exists() {
        return default;
    }
    roots()
        .into_iter()
        .skip(1)
        .map(|dir| dir.join(name))
        .find(|p| p.is_dir())
        .unwrap_or(default)
}
fn app_name(value: &Value) -> Option<&str> {
    let path = value.as_str()?;
    if !path.ends_with(".app") {
        return None;
    }
    Path::new(path).file_name()?.to_str()
}
pub(super) fn app_path(item: &Value) -> Option<String> {
    let list = item["artifacts"].as_array()?;
    let a = list.iter().find(|a| a.get("app").is_some())?;
    let path = a["target"]
        .as_str()
        .map(PathBuf::from)
        .or_else(|| Some(installed_path(app_name(&a["app"][0])?)))?;
    path.to_str().map(String::from)
}
pub(super) fn enrich(p: &mut Package, index: &Value) {
    let data = &index[if p.cask { "casks" } else { "formulae" }][&p.id];
    (p.lifecycle, p.reason) = super::package::lifecycle(data);
    p.description = data["desc"].as_str().unwrap_or_default().into();
    if let Some(name) = data["names"][0].as_str() {
        p.name = name.into()
    }
    if p.cask
        && let Some(list) = data["raw_artifacts"].as_array()
    {
        p.path = list
            .iter()
            .find(|a| a[0] == ":app")
            .and_then(|a| app_name(&a[1][0]))
            .map(|n| format!("/Applications/{n}"));
    }
}
fn bundle(path: &Path, key: &str) -> Option<String> {
    let bytes = crate::mac_apps::prefix(&path.join("Contents/Info.plist"), 2_097_152)?;
    let data: std::collections::HashMap<String, plist::Value> = plist::from_bytes(&bytes).ok()?;
    let value = data.get(key)?.as_string()?.trim();
    (!value.is_empty()).then(|| value.to_owned())
}
pub(crate) fn roots() -> Vec<PathBuf> {
    let mut roots = vec![PathBuf::from("/Applications")];
    if let Some(home) = std::env::var_os("HOME") {
        roots.push(PathBuf::from(home).join("Applications"))
    }
    if let Some(dir) = crate::local_paths::get("appdir")
        && !roots.contains(&dir)
    {
        roots.push(dir);
    }
    roots
}
pub(super) fn allowed(path: &Path) -> bool {
    path.extension().is_some_and(|v| v == "app")
        && path.is_dir()
        && !path.is_symlink()
        && roots().iter().any(|r| Some(r.as_path()) == path.parent())
}
#[tauri::command]
pub(crate) async fn applications() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        roots()
            .into_iter()
            .filter_map(|root| fs::read_dir(root).ok())
            .flatten()
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| allowed(path))
            .filter_map(|path| path.to_str().map(String::from))
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

fn image(file: &Path, mime: &str) -> Option<String> {
    if !file.is_file() || file.is_symlink() || file.metadata().ok()?.len() > 5_000_000 {
        return None;
    }
    use base64::prelude::*;
    let data = crate::mac_apps::prefix(file, 5_000_001)?;
    if data.len() > 5_000_000 {
        return None;
    }
    Some(format!(
        "data:image/{mime};base64,{}",
        BASE64_STANDARD.encode(data)
    ))
}
fn icon(app: &Path) -> Option<String> {
    if !allowed(app) {
        return None;
    }
    let name = bundle(app, "CFBundleIconFile")?;
    if name.contains('/') || name.starts_with('.') {
        return None;
    }
    let source = app
        .join("Contents/Resources")
        .join(if name.ends_with(".icns") {
            name
        } else {
            format!("{name}.icns")
        });
    if !source.is_file() || source.is_symlink() {
        return None;
    }
    let stamp = source.metadata().ok()?.modified().ok()?;
    type IconCache = std::collections::VecDeque<(PathBuf, std::time::SystemTime, String)>;
    static ICONS: std::sync::Mutex<IconCache> = std::sync::Mutex::new(IconCache::new());
    if let Some((_, _, url)) = ICONS
        .lock()
        .ok()?
        .iter()
        .find(|(file, time, _)| *file == source && *time == stamp)
    {
        return Some(url.clone());
    }
    let folder = std::env::temp_dir().join(format!(
        "octodeck-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()?
            .as_nanos()
    ));
    fs::create_dir(&folder).ok()?;
    let dest = folder.join("icon.png");
    let out = Command::new("/usr/bin/sips")
        .args(["-s", "format", "png", "-Z", "144"])
        .arg(&source)
        .arg("--out")
        .arg(&dest)
        .output();
    let result = if out.is_ok_and(|o| o.status.success()) {
        image(&dest, "png")
    } else {
        None
    };
    let _ = fs::remove_file(dest);
    let _ = fs::remove_dir(folder);
    if let Some(url) = &result
        && let Ok(mut cache) = ICONS.lock()
    {
        cache.retain(|(p, _, _)| *p != source);
        cache.push_front((source, stamp, url.clone()));
        cache.truncate(160);
    }
    result
}
#[tauri::command]
pub(crate) async fn media(
    id: String,
    cask: bool,
    index: Option<usize>,
) -> Result<(usize, Option<String>), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !valid(&id) {
            return Err("invalid".into());
        }
        let suffix = Path::new(if cask { "cask" } else { "formula" }).join(&id);
        let files = crate::storage::root()
            .and_then(|dir| fs::read_dir(dir.join("screenshots").join(&suffix)))
            .or_else(|_| fs::read_dir(crate::storage::legacy()?.join("Screenshots").join(&suffix)));
        let mut files = files
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| {
                let file = entry.path();
                let mime = match file.extension()?.to_str()? {
                    "png" => "png",
                    "jpg" | "jpeg" => "jpeg",
                    _ => return None,
                };
                let info = file.symlink_metadata().ok()?;
                (info.is_file()
                    && info.len() <= 5_000_000
                    && !file.ancestors().any(Path::is_symlink))
                .then_some((file, mime))
            })
            .take(8)
            .collect::<Vec<_>>();
        files.sort();
        let url = index
            .and_then(|i| files.get(i))
            .and_then(|(path, mime)| image(path, mime));
        Ok((files.len(), url))
    })
    .await
    .map_err(|e| e.to_string())?
}

pub(super) fn adopt(input: &str, confirmed: Option<&str>) -> Result<String, String> {
    let (id, path): (String, PathBuf) = serde_json::from_str(input).map_err(|_| "stale")?;
    if !valid(&id)
        || id.ends_with(".rb")
        || !allowed(&path)
        || !matches!(id.split('/').count(), 1 | 3)
    {
        return Err("stale".into());
    }
    let app = path.file_name().and_then(|s| s.to_str()).ok_or("stale")?;
    let folder = path.parent().and_then(|p| p.to_str()).ok_or("stale")?;
    let identifier = bundle(&path, "CFBundleIdentifier").ok_or("stale")?;
    let info = run(&["info", "--json=v2", "--cask", &id], &mut String::new())?;
    let data: Value = serde_json::from_str(&info).map_err(|e| e.to_string())?;
    let item = &data["casks"][0];
    let artifact = app_path(item).ok_or("mismatch")?;
    if item["full_token"] != id
        || !item["installed"].is_null()
        || Path::new(&artifact).file_name() != path.file_name()
    {
        return Err("mismatch".into());
    }
    let version = bundle(&path, "CFBundleShortVersionString").unwrap_or_default();
    let source = item["tap"].as_str().ok_or("stale")?;
    let target = item["version"].as_str().ok_or("stale")?;
    let appdir = format!("--appdir={folder}");
    let args = ["install", "--cask", "--adopt", &appdir, &id];
    let checksum = item["sha256"].as_str().unwrap_or_default();
    let plan = format!(
        "{folder}/{app}\n{identifier} · {version}\n{source} · {id} · {target}\nSHA-256 · {checksum}\nbrew {}",
        args.join(" ")
    );
    if !tools::checked(&plan, confirmed)? {
        return Ok(plan);
    }
    let output = tools::call(&args)?;
    let installed = parse(&run(
        &["info", "--json=v2", "--cask", &id],
        &mut String::new(),
    )?)?;
    let registration = lookup(&installed, &id, true)?;
    if registration.current.is_empty()
        || registration.path.as_deref().map(Path::new) != Some(path.as_path())
        || !allowed(&path)
        || bundle(&path, "CFBundleIdentifier") != Some(identifier)
    {
        return Err("stale".into());
    }
    Ok(output)
}

#[tauri::command]
pub(crate) async fn app_icon(path: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || icon(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())
}

#[derive(Serialize, Default)]
pub(crate) struct Assessment {
    signature: Option<bool>,
    gatekeeper: Option<bool>,
    quarantine: Option<bool>,
    bound: bool,
}

fn assess(app: &Path) -> Assessment {
    if !allowed(app) {
        return Assessment::default();
    }
    let check = |bin: &str, args: &[&str]| Command::new(bin).args(args).arg(app).output().ok();
    let signature =
        check("/usr/bin/codesign", &["--verify", "--strict"]).and_then(|v| match v.status.code() {
            Some(0) => Some(true),
            Some(1) => Some(false),
            _ => None,
        });
    let gatekeeper = check("/usr/sbin/spctl", &["--assess", "--type", "execute"]).and_then(|v| {
        match v.status.code() {
            Some(0) => Some(true),
            Some(3) => Some(false),
            _ => None,
        }
    });
    let quarantine = check("/usr/bin/xattr", &[])
        .filter(|v| v.status.success())
        .map(|v| {
            String::from_utf8_lossy(&v.stdout)
                .lines()
                .any(|s| s == "com.apple.quarantine")
        });
    Assessment {
        signature,
        gatekeeper,
        quarantine,
        bound: false,
    }
}

fn installed_application(store: &Store, id: &str) -> Result<PathBuf, String> {
    let package = lookup(&store.0.try_lock().map_err(|_| "busy")?[..], id, true)?;
    package
        .path
        .filter(|_| !package.current.is_empty())
        .map(PathBuf::from)
        .filter(|p| allowed(p))
        .ok_or_else(|| "stale".into())
}

fn linked_app(root: &Path, id: &str, version: &str, app: &Path) -> Option<(u64, u64)> {
    use std::os::unix::fs::MetadataExt;
    if !valid(id) || version.is_empty() || version.starts_with('.') || version.contains('/') {
        return None;
    }
    let link = root
        .join(id.rsplit('/').next()?)
        .join(version)
        .join(app.file_name()?);
    if !link.is_symlink() || link.canonicalize().ok()? != app.canonicalize().ok()? {
        return None;
    }
    let meta = app.symlink_metadata().ok()?;
    meta.is_dir().then_some((meta.dev(), meta.ino()))
}

fn binding(store: &Store, id: &str, app: &Path) -> Option<(u64, u64, String)> {
    let package = lookup(&store.0.try_lock().ok()?[..], id, true).ok()?;
    let root = crate::local_paths::brew_prefix().join("Caskroom");
    let (device, inode) = linked_app(&root, id, &package.current, app)?;
    Some((device, inode, bundle(app, "CFBundleIdentifier")?))
}

fn safe_to_release(data: &Assessment) -> bool {
    data.signature == Some(true) && data.gatekeeper == Some(true) && data.quarantine == Some(true)
}
#[tauri::command]
pub(crate) async fn release_quarantine(
    store: tauri::State<'_, Store>,
    id: String,
    confirmed: String,
) -> Result<(), String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let app = installed_application(&store, &id)?;
        if confirmed != app.to_string_lossy() || !safe_to_release(&assess(&app)) {
            return Err("stale".into());
        }
        let original = binding(&store, &id, &app).ok_or("stale")?;
        crate::auth::check("quarantine")?;
        if installed_application(&store, &id)? != app
            || !safe_to_release(&assess(&app))
            || binding(&store, &id, &app) != Some(original)
        {
            return Err("stale".into());
        }
        let output = journal::query(
            Command::new("/usr/bin/xattr")
                .args(["-s", "-d", "com.apple.quarantine"])
                .arg(app),
            10,
        )
        .map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err("authDenied".into());
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) async fn show_application(
    store: tauri::State<'_, Store>,
    id: String,
    reveal: bool,
) -> Result<(), String> {
    let path = installed_application(&store, &id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut command = Command::new("/usr/bin/open");
        if reveal {
            command.arg("-R");
        }
        let output = command.arg(path).output().map_err(|e| e.to_string())?;
        if output.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&output.stderr).into_owned())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn protection(
    store: tauri::State<'_, Store>,
    id: String,
) -> Result<Assessment, String> {
    let path = installed_application(&store, &id)?;
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut result = assess(&path);
        result.bound = binding(&store, &id, &path).is_some();
        result
    })
    .await
    .map_err(|e| e.to_string())
}

pub(crate) fn fetch(url: &str) -> Result<Value, String> {
    let out = Command::new("/usr/bin/curl")
        .args([
            "-q",
            "-fsS",
            "-A",
            concat!(
                "OctoDeck/",
                env!("CARGO_PKG_VERSION"),
                " (macOS package manager; com.kira.octodeck)"
            ),
            "--max-time",
            "15",
            "--max-filesize",
            "8388608",
            url,
        ])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err("offline".into());
    }
    serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn discovery(
    days: u16,
    cask: bool,
    since: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut data = collection(days, cask)?;
        if days == 0
            && let Some(start) = since
        {
            filter_dates(&mut data, &start);
        }
        Ok::<Value, String>(data)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn filter_dates(data: &mut Value, start: &str) {
    if let Some(dates) = data.as_object_mut() {
        dates.retain(|_, date| date.as_str().is_some_and(|v| v >= start));
    }
}

fn collection(days: u16, cask: bool) -> Result<Value, String> {
    if days == 0 {
        return super::provider::added_dates();
    }
    if !matches!(days, 30 | 90 | 365) {
        return Err("format".into());
    }
    let group = if cask { "cask-install" } else { "install" };
    let data = fetch(&format!(
        "https://formulae.brew.sh/api/analytics/{group}/{days}d.json"
    ))?;
    counts(&data, cask)
}

fn counts(data: &Value, cask: bool) -> Result<Value, String> {
    let items = data["items"].as_array().ok_or("format")?;
    let mut result = serde_json::Map::new();
    for entry in items {
        if let (Some(name), Some(count)) = (
            entry[if cask { "cask" } else { "formula" }].as_str(),
            entry["count"].as_str(),
        ) {
            result.insert(name.into(), Value::String(count.replace(',', "")));
        }
    }
    Ok(Value::Object(result))
}

#[tauri::command]
pub(crate) async fn local_info(
    store: tauri::State<'_, Store>,
    id: String,
) -> Result<(Option<u64>, Option<String>), String> {
    let path = installed_application(&store, &id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let app = path.as_path();
        if !allowed(app) {
            return (None, None);
        }
        let size = Command::new("/usr/bin/du")
            .arg("-sk")
            .arg(app)
            .output()
            .ok()
            .filter(|out| out.status.success())
            .and_then(|out| {
                String::from_utf8(out.stdout)
                    .ok()?
                    .split_whitespace()
                    .next()?
                    .parse()
                    .ok()
            });
        (size, bundle(app, "CFBundleShortVersionString"))
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub(crate) struct Release {
    tag: String,
    body: String,
    date: String,
}
fn published(data: &Value) -> Result<Vec<Release>, String> {
    let entries = data.as_array().ok_or("format")?;
    Ok(entries
        .iter()
        .filter_map(|entry| {
            if entry["draft"] == true || entry["prerelease"] == true {
                return None;
            }
            let body = entry["body"].as_str()?.trim();
            if body.is_empty() {
                return None;
            }
            Some(Release {
                tag: entry["tag_name"].as_str()?.to_owned(),
                body: body.chars().take(32000).collect(),
                date: entry["published_at"].as_str()?.to_owned(),
            })
        })
        .take(10)
        .collect())
}
#[tauri::command]
pub(crate) async fn release_notes(repository: String) -> Result<Vec<Release>, String> {
    if !valid(&repository) || repository.split('/').count() != 2 {
        return Err("format".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let result = crate::github::repo(&repository, true)?;
        published(&result)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub(crate) fn website(value: &str) -> Result<tauri::Url, String> {
    let url = tauri::Url::parse(value).map_err(|_| "format")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("format".into());
    }
    Ok(url)
}
#[tauri::command]
pub(crate) async fn open_website(address: String) -> Result<(), String> {
    let url = website(&address)?;
    tauri::async_runtime::spawn_blocking(move || {
        let output = Command::new("/usr/bin/open")
            .arg(url.as_str())
            .output()
            .map_err(|e| e.to_string())?;
        if output.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&output.stderr).into_owned())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn website_accepts_only_web_pages() {
        assert!(website("https://example.org/page").is_ok());
        for address in [
            "file:///tmp/test",
            "--help",
            "javascript:alert(1)",
            "https://user:password@example.org",
        ] {
            assert!(website(address).is_err())
        }
    }
    #[test]
    fn news_only_contains_published_notes() {
        let data = serde_json::json!([{"tag_name":"v2","published_at":"2026-01-01","body":"test","prerelease":true},{"tag_name":"v1","published_at":"2025-01-01","body":"changes"},{"tag_name":"v0","published_at":"2024-01-01","body":" "}]);
        let list = published(&data).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].tag, "v1");
    }
    #[test]
    fn quarantine_binding_rejects_namesakes_and_broken_links() -> std::io::Result<()> {
        let root = std::env::temp_dir().join(format!("atlas-binding-{}", std::process::id()));
        fs::create_dir(&root)?;
        let app = root.join("Example.app");
        let other = root.join("copy/Example.app");
        let link = root.join("example/1/Example.app");
        fs::create_dir(&app)?;
        fs::create_dir_all(&other)?;
        fs::create_dir_all(link.parent().unwrap())?;
        std::os::unix::fs::symlink(&app, &link)?;
        assert!(linked_app(&root, "example", "1", &app).is_some());
        assert!(linked_app(&root, "example", "1", &other).is_none());
        assert!(linked_app(&root, "example", "../1", &app).is_none());
        fs::remove_dir(&app)?;
        assert!(linked_app(&root, "example", "1", &other).is_none());
        fs::remove_dir_all(root)
    }
    #[test]
    fn quarantine_requires_positive_checks() {
        let mut data = Assessment::default();
        assert!(!safe_to_release(&data));
        data.signature = Some(true);
        data.quarantine = Some(true);
        assert!(!safe_to_release(&data));
        data.gatekeeper = Some(true);
        assert!(safe_to_release(&data));
        data.signature = Some(false);
        assert!(!safe_to_release(&data));
    }
    #[test]
    fn app_paths_use_explicit_target_and_skip_other_artifacts() {
        let obj = serde_json::json!({"artifacts":[{"pkg":["any.pkg"]},{"app":["nested/Tool.app"],"target":"/Applications/Custom.app"}]});
        assert_eq!(app_path(&obj).as_deref(), Some("/Applications/Custom.app"));
        assert_eq!(
            app_path(&serde_json::json!({"artifacts":[{"pkg":["x.pkg"]}]})),
            None
        );
        assert!(!allowed(Path::new("/tmp/Fake.app")));
    }
    #[test]
    #[ignore = "requires local Homebrew metadata"]
    fn cached_catalog_and_real_icon() {
        let cache = index().expect("local API cache");
        assert!(cache["formulae"].as_object().unwrap().len() > 100);
        let mut firefox =
            Package::parse(&serde_json::json!({"full_token":"firefox"}), true).unwrap();
        enrich(&mut firefox, &cache);
        assert!(!firefox.description.is_empty());
        assert_eq!(firefox.path.as_deref(), Some("/Applications/Firefox.app"));
        let apps = tauri::async_runtime::block_on(applications()).unwrap();
        if apps.iter().any(|s| s == "/Applications/Firefox.app") {
            assert!(icon(Path::new("/Applications/Firefox.app")).is_some());
        }
        println!(
            "{} formulae, {} casks, {} app paths",
            cache["formulae"].as_object().unwrap().len(),
            cache["casks"].as_object().unwrap().len(),
            apps.len()
        );
    }

    #[test]
    fn recent_dates_respect_the_selected_window() {
        let mut data =
            serde_json::json!({"new":"2026-12-01T01:01:00Z","old":"2026-10-01T02:00:00Z"});
        filter_dates(&mut data, "2026-11-15T10:00:00.000Z");
        assert_eq!(data, serde_json::json!({"new":"2026-12-01T01:01:00Z"}));
    }
    #[test]
    fn chart_counts_are_scoped_to_package_type() {
        let response = serde_json::json!({"items":[{"cask":"alpha","count":"1,300"},{"formula":"beta","count":"42"}]});
        assert_eq!(
            counts(&response, true).unwrap(),
            serde_json::json!({"alpha":"1300"})
        );
        assert_eq!(
            counts(&response, false).unwrap(),
            serde_json::json!({"beta":"42"})
        );
        assert!(collection(2, true).is_err());
    }
    #[test]
    fn unavailable_assessment_has_no_success_or_failure() {
        let v = assess(Path::new("/tmp/NotAnApp"));
        assert_eq!(
            (v.signature, v.gatekeeper, v.quarantine),
            (None, None, None)
        );
    }
}

#[test]
fn image_data_is_encoded_without_line_breaks_and_rejects_oversize_files() {
    let path = std::env::temp_dir().join(format!(
        "octodeck-image-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let mut f = fs::File::create_new(&path).unwrap();
    std::io::Write::write_all(&mut f, b"abc").unwrap();
    let value = image(&path, "png");
    f.set_len(5_000_001).unwrap();
    let large = image(&path, "png");
    fs::remove_file(path).unwrap();
    assert_eq!(value.as_deref(), Some("data:image/png;base64,YWJj"));
    assert!(large.is_none());
}
