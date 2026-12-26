use super::{Inventory, Item, journal, part, read};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::BTreeSet, fs, os::unix::fs::PermissionsExt, path::PathBuf, process::Command,
};

#[derive(Serialize)]
pub(super) struct Context {
    paths: Vec<String>,
    selected: String,
    writable: bool,
}

// Only accept interpreters discovered in installation directories. Never execute a path supplied by the WebView.
pub(crate) fn interpreters() -> Vec<String> {
    let Ok(preferred) = crate::local_paths::resolve("python3") else {
        return vec![];
    };
    let mut dirs = vec![
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
    ];
    if let Ok(versions) = fs::read_dir("/Library/Frameworks/Python.framework/Versions") {
        dirs.extend(versions.flatten().map(|e| e.path().join("bin")));
    }
    if let Ok(home) = crate::storage::home() {
        dirs.push(home.join(".local/bin"));
        if let Ok(versions) = fs::read_dir(home.join(".pyenv/versions")) {
            dirs.extend(versions.flatten().map(|e| e.path().join("bin")));
        }
    }
    for root in ["/opt/homebrew/opt", "/usr/local/opt"] {
        if let Ok(entries) = fs::read_dir(root) {
            dirs.extend(
                entries
                    .flatten()
                    .filter(|e| {
                        e.file_name().to_str().is_some_and(|s| {
                            s.strip_prefix("python@3.")
                                .is_some_and(|minor| minor.parse::<u16>().is_ok())
                        })
                    })
                    .map(|e| e.path().join("bin")),
            );
        }
    }
    discover(dirs, preferred)
}

fn minor_version(path: &str) -> Option<u16> {
    std::path::Path::new(path)
        .file_name()?
        .to_str()?
        .strip_prefix("python3.")?
        .parse()
        .ok()
}
fn discover(dirs: Vec<PathBuf>, preferred: Option<PathBuf>) -> Vec<String> {
    let mut found = BTreeSet::new();
    for bin in dirs {
        if bin.join("../pyvenv.cfg").exists() {
            continue;
        }
        let Ok(files) = fs::read_dir(bin) else {
            continue;
        };
        for file in files.flatten() {
            let name = file.file_name();
            let Some(name) = name.to_str() else { continue };
            if name != "python3" && minor_version(name).is_none() {
                continue;
            }
            if let Ok(path) = file.path().canonicalize()
                && path
                    .metadata()
                    .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
                && let Some(value) = path.to_str()
            {
                found.insert(value.to_owned());
            }
        }
    }
    let mut list: Vec<_> = found.into_iter().rev().collect();
    list.sort_by_key(|p| std::cmp::Reverse(minor_version(p)));
    if let Some(path) = preferred
        && !path
            .parent()
            .is_some_and(|p| p.join("../pyvenv.cfg").exists())
        && let Ok(real) = path.canonicalize()
        && let Some(s) = real.to_str()
    {
        list.retain(|p| p != s);
        list.insert(0, s.into());
    }
    list
}

pub(super) fn normalize(name: &str) -> String {
    name.split(['-', '_', '.'])
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-")
        .to_ascii_lowercase()
}

pub(super) fn installed() -> bool {
    interpreters().iter().any(|path| {
        journal::query(pip(path).arg("--version"), 3).is_ok_and(|out| out.status.success())
    })
}

pub(super) fn pip(path: &str) -> Command {
    let mut command = Command::new(path);
    command
        .current_dir("/")
        .env("PIP_CONFIG_FILE", "/dev/null")
        .args([
            "-I",
            "-B",
            "-m",
            "pip",
            "--isolated",
            "--disable-pip-version-check",
            "--no-input",
        ]);
    command
}

fn json(cmd: &mut Command) -> Result<Value, String> {
    let output = journal::query(cmd, 60).map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).into_owned());
    }
    serde_json::from_slice(&output.stdout).map_err(|e| e.to_string())
}

fn packages(data: &Value, writable: bool) -> Result<Vec<Item>, String> {
    Ok(data["installed"]
        .as_array()
        .ok_or("invalid")?
        .iter()
        .filter_map(|p| {
            let meta = &p["metadata"];
            let name = meta["name"].as_str().filter(|s| part(s))?;
            let id = normalize(name);
            let managed =
                writable && p["installer"] == "pip" && p["direct_url"].is_null() && id != "pip";
            Some(Item {
                name: name.into(),
                id,
                current: meta["version"].as_str()?.into(),
                origin: p["installer"].as_str().unwrap_or_default().into(),
                path: p["metadata_location"].as_str().unwrap_or_default().into(),
                detail: meta["summary"].as_str().unwrap_or_default().into(),
                managed,
                upgradable: managed,
                ..Item::default()
            })
        })
        .collect())
}

fn apply_updates(items: &mut [Item], data: &Value) -> Result<(), String> {
    for row in data.as_array().ok_or("invalid")? {
        let id = normalize(row["name"].as_str().ok_or("invalid")?);
        if let Some(item) = items
            .iter_mut()
            .find(|p| p.upgradable && p.id == id && row["version"] == p.current)
        {
            item.latest = row["latest_version"].as_str().ok_or("invalid")?.into();
        }
    }
    Ok(())
}

pub(super) fn inventory(requested: Option<&str>, updates: bool) -> Result<Inventory, String> {
    let paths = interpreters();
    let selected = match requested {
        Some(p) if paths.iter().any(|known| known == p) => p.to_owned(),
        Some(_) => return Err("stale".into()),
        None => paths.first().ok_or("CLI: python3")?.clone(),
    };
    let mut cmd = Command::new(&selected);
    let probe = r#"import importlib.util, json, os, sys, sysconfig
marker = os.path.join(sysconfig.get_path("stdlib"), "EXTERNALLY-MANAGED")
print(json.dumps({
    "base": sys.prefix == sys.base_prefix,
    "pip": importlib.util.find_spec("pip") is not None,
    "writable": not os.path.exists(marker) and os.access(sysconfig.get_path("purelib"), os.W_OK),
}))"#;
    cmd.current_dir("/").args(["-I", "-B", "-c", probe]);
    let result = json(&mut cmd)?;
    let writable = result["base"] == true && result["writable"] == true && result["pip"] == true;
    let mut items = vec![];
    let mut notice = String::new();
    if result["base"] != true || result["pip"] != true {
        notice = "CLI: pip".into();
    } else {
        match json(pip(&selected).args(["inspect", "--local"])).and_then(|v| packages(&v, writable))
        {
            Ok(rows) => items = rows,
            Err(e) => {
                notice = if e.is_empty() {
                    "pip inspect".into()
                } else {
                    e
                }
            }
        }
    }
    if updates
        && items.iter().any(|p| p.upgradable)
        && let Err(e) = json(pip(&selected).args(["list", "--outdated", "--format=json"]))
            .and_then(|v| apply_updates(&mut items, &v))
    {
        notice = e;
    }
    items.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(Inventory {
        items,
        notice,
        python: Some(Context {
            paths,
            selected,
            writable,
        }),
    })
}

pub(super) fn args(op: &str, id: &str, rows: &[Item]) -> Result<Vec<String>, String> {
    if !part(id) || normalize(id) != id || id == "pip" {
        return Err("invalid".into());
    }
    let existing = rows.iter().find(|p| p.id == id);
    let mut args = match op {
        "install" if existing.is_none() => vec!["install".into()],
        "upgrade" if existing.is_some_and(|p| p.upgradable) => {
            vec!["install".into(), "--upgrade".into()]
        }
        "remove" if existing.is_some_and(|p| p.managed) => vec!["uninstall".into(), "--yes".into()],
        _ => return Err("stale".into()),
    };
    args.push(id.into());
    Ok(args)
}

pub(super) fn display(path: &str, args: &[String]) -> String {
    format!(
        "{path:?} -I -B -m pip --isolated --disable-pip-version-check --no-input {}",
        args.join(" ")
    )
}
pub(super) fn action(
    path: &str,
    op: &str,
    id: &str,
    expected: Option<super::Review<'_>>,
) -> Result<(String, Command), String> {
    let snapshot = inventory(
        Some(path),
        expected.as_ref().is_some_and(super::Review::needs_check),
    )?;
    if let Some(review) = expected {
        review.verify(&snapshot.items, id)?;
    }
    if !snapshot.notice.is_empty() || !snapshot.python.is_some_and(|p| p.writable) {
        return Err("stale".into());
    }
    let args = args(op, id, &snapshot.items)?;
    let mut command = pip(path);
    command.args(&args);
    let display = display(path, &args);
    Ok((display, command))
}

pub(super) fn tools(text: &str) -> Result<Vec<Item>, String> {
    let data: Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
    Ok(data["venvs"]
        .as_object()
        .ok_or("invalid")?
        .iter()
        .filter_map(|(id, env)| {
            let main = &env["metadata"]["main_package"];
            let name = main["package"].as_str()?;
            if !part(id) || !part(name) {
                return None;
            }
            let spec = main["package_or_url"].as_str().unwrap_or_default();
            let pinned = main["pinned"] == true || env["metadata"]["pinned"] == true;
            Some(Item {
                id: id.clone(),
                name: name.into(),
                current: main["package_version"].as_str()?.into(),
                detail: main["apps"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .collect::<Vec<_>>()
                    .join(", "),
                managed: true,
                pinned,
                upgradable: normalize(spec) == normalize(name) && !pinned,
                ..Item::default()
            })
        })
        .collect())
}

pub(super) fn check_tool(item: &Item) -> Result<String, String> {
    let raw = read(
        "pipx",
        &[
            "runpip",
            &item.id,
            "list",
            "--outdated",
            "--format=json",
            "--disable-pip-version-check",
        ],
    )?;
    let data: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    Ok(data
        .as_array()
        .ok_or("invalid")?
        .iter()
        .find(|row| {
            row["name"]
                .as_str()
                .is_some_and(|s| normalize(s) == normalize(&item.name))
                && row["version"] == item.current
        })
        .and_then(|row| row["latest_version"].as_str())
        .unwrap_or_default()
        .into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn discovers_distinct_python_versions_without_running_them() {
        use std::os::unix::fs::symlink;
        let root = std::env::temp_dir().join(format!(
            "octodeck-versions-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&root).unwrap();
        for name in [
            "python3.9",
            "python3.13",
            "python3.14",
            "python3.15",
            "python3.14-config",
        ] {
            let path = root.join(name);
            fs::write(&path, []).unwrap();
            fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
        }
        symlink(root.join("python3.15"), root.join("python3")).unwrap();
        let list = discover(vec![root.clone()], None);
        assert_eq!(
            list.iter()
                .filter_map(|p| minor_version(p))
                .collect::<Vec<_>>(),
            [15, 14, 13, 9]
        );
        let file = root.join("local-paths.json");
        let selection = std::collections::BTreeMap::from([("python3", root.join("python3.13"))]);
        crate::storage::write(&file, &selection).unwrap();
        let mut restored: std::collections::BTreeMap<String, PathBuf> =
            serde_json::from_slice(&fs::read(file).unwrap()).unwrap();
        let preferred = discover(vec![root.clone()], restored.remove("python3"));
        assert_eq!(minor_version(&preferred[0]), Some(13));
        assert_eq!(preferred.len(), 4);
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn protected_and_foreign_packages_never_offer_mutations() {
        let raw = json!({"installed":[
            {"metadata":{"name":"Demo_Tool","version":"1"},"installer":"pip"},
            {"metadata":{"name":"certifi","version":"2"},"installer":"brew"},
            {"metadata":{"name":"local","version":"3"},"installer":"pip","direct_url":{"url":"file:///local"}}
        ]});
        let protected = packages(&raw, false).unwrap();
        assert!(protected.iter().all(|p| !p.managed));
        let mut rows = packages(&raw, true).unwrap();
        assert_eq!(
            args("upgrade", "demo-tool", &rows).unwrap(),
            ["install", "--upgrade", "demo-tool"]
        );
        assert_eq!(
            args("remove", "demo-tool", &rows).unwrap(),
            ["uninstall", "--yes", "demo-tool"]
        );
        assert!(args("install", "demo-tool", &rows).is_err());
        for id in ["certifi", "local", "pip", "--prefix", "../file"] {
            assert!(args("remove", id, &rows).is_err());
        }
        apply_updates(
            &mut rows,
            &json!([{"name":"demo.tool","version":"1","latest_version":"2"}]),
        )
        .unwrap();
        assert_eq!(rows[0].latest, "2");
    }

    #[test]
    fn pipx_only_updates_unpinned_registry_tools() {
        let data = json!({"venvs":{
            "ruff":{"metadata":{"main_package":{"package":"ruff","package_version":"0.12","pinned":true}}},
            "black":{"metadata":{"main_package":{"package":"black","package_version":"25.0","package_or_url":"black"}}}
        }});
        let rows = tools(&data.to_string()).unwrap();
        assert!(
            rows.iter()
                .any(|p| p.name == "ruff" && p.pinned && !p.upgradable)
        );
        assert!(rows.iter().any(|p| p.name == "black" && p.upgradable));
    }

    #[test]
    fn pipx_retains_environment_ids_and_skips_pins() {
        let rows=tools(r#"{"venvs":{"ruff-test":{"metadata":{"main_package":{"package":"ruff","package_version":"0.12","package_or_url":"ruff==0.12"}}}}}"#).unwrap();
        assert_eq!(rows[0].id, "ruff-test");
        assert!(!rows[0].upgradable);
    }
}
