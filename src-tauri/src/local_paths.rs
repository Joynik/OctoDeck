// Machine-specific choices never travel with portable settings or snapshots.
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    process::Command,
    sync::{LazyLock, RwLock},
};

type Paths = BTreeMap<String, PathBuf>;
const KEYS: &[&str] = &[
    "appdir",
    "brew",
    "cargo",
    "rustup",
    "go",
    "dart",
    "python3",
    "pipx",
    "uv",
    "uvx",
    "npm",
    "npx",
    "pnpm",
    "bun",
    "mise",
    "sdkmanager",
    "mas",
    "ollama",
];
fn file() -> std::io::Result<PathBuf> {
    Ok(crate::storage::root()?.join("local-paths.json"))
}
static PATHS: LazyLock<RwLock<Paths>> = LazyLock::new(|| {
    #[cfg(test)]
    let paths = Paths::new();
    #[cfg(not(test))]
    let paths = file()
        .ok()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|v| serde_json::from_slice(&v).ok())
        .unwrap_or_default();
    RwLock::new(paths)
});
pub(crate) fn valid(key: &str, path: &Path) -> bool {
    if !KEYS.contains(&key)
        || !path.is_absolute()
        || path
            .to_str()
            .is_none_or(|s| s.chars().any(char::is_control))
    {
        return false;
    }
    if key == "appdir" {
        return path.is_dir() && path.parent().is_some() && !path.starts_with("/System");
    }
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return false;
    };
    (name == key
        || key == "python3"
            && name
                .strip_prefix("python3.")
                .is_some_and(|v| v.parse::<u16>().is_ok()))
        && crate::global::availability::executable(path)
}

pub(crate) fn get(key: &str) -> Option<PathBuf> {
    resolve(key).ok().flatten()
}
pub(crate) fn resolve(key: &str) -> Result<Option<PathBuf>, String> {
    let paths = PATHS.read().map_err(|_| "stale")?;
    chosen(&paths, key)
}
fn chosen(paths: &Paths, key: &str) -> Result<Option<PathBuf>, String> {
    let Some(path) = paths.get(key).cloned() else {
        return Ok(None);
    };
    valid(key, &path)
        .then_some(Some(path))
        .ok_or_else(|| format!("CLI: {key}"))
}
fn unavailable(paths: &Paths) -> Vec<String> {
    let mut result = Vec::new();
    for (key, path) in paths {
        if valid(key, path) {
            continue;
        }
        let affected: &[&str] = match key.as_str() {
            "python3" => &["pip"],
            "sdkmanager" => &["android"],
            "npx" => &["npx", "skills"],
            "npm" => &["npm", "npx"],
            "uv" => &["uv", "uvx"],
            "bun" => &["bun", "bunx"],
            "appdir" => continue,
            other => &[other],
        };
        result.extend(affected.iter().map(|name| name.to_string()));
    }
    result
}
pub(crate) fn invalid_managers() -> Vec<String> {
    unavailable(&PATHS.read().unwrap_or_else(|e| e.into_inner()))
}
pub(crate) fn brew() -> Result<PathBuf, String> {
    Ok(resolve("brew")?.unwrap_or_else(|| crate::brew::BREW.into()))
}
fn prefix(binary: &Path) -> &Path {
    match binary.parent().and_then(Path::parent) {
        Some(root) if root == Path::new("/usr/local/Homebrew") => Path::new("/usr/local"),
        Some(root) => root,
        None => Path::new("/opt/homebrew"),
    }
}
pub(crate) fn brew_prefix() -> PathBuf {
    let paths = PATHS.read().unwrap_or_else(|e| e.into_inner());
    let binary = paths
        .get("brew")
        .map_or(Path::new(crate::brew::BREW), PathBuf::as_path);
    prefix(binary).to_owned()
}
fn choose(key: &str) -> Result<Option<PathBuf>, String> {
    let script = if key == "appdir" {
        r#"POSIX path of (choose folder with prompt "OctoDeck · Homebrew Cask")"#.to_string()
    } else {
        format!(r#"POSIX path of (choose file with prompt "OctoDeck · {key}")"#)
    };
    let out = Command::new("/usr/bin/osascript")
        .args(["-e", &script])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        if String::from_utf8_lossy(&out.stderr).contains("-128") {
            return Ok(None);
        }
        return Err("Finder".into());
    }
    let name = String::from_utf8(out.stdout).map_err(|e| e.to_string())?;
    let path = PathBuf::from(name.strip_suffix('\n').unwrap_or(&name));
    if !valid(key, &path) {
        return Err(key.into());
    }
    Ok(Some(path))
}
#[derive(serde::Serialize)]
pub(crate) struct Locations {
    manual: Paths,
    detected: Paths,
    interpreters: Vec<String>,
    home: Option<PathBuf>,
}

fn select_python(requested: &str, available: Vec<String>) -> Result<PathBuf, String> {
    available
        .into_iter()
        .find(|path| path == requested)
        .map(PathBuf::from)
        .ok_or_else(|| "stale".into())
}

#[tauri::command]
pub(crate) async fn local_paths(
    store: tauri::State<'_, crate::brew::Store>,
    key: Option<String>,
    reset: bool,
    interpreter: Option<String>,
) -> Result<Locations, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let change = match key {
            Some(k) if k == "python3" && !reset && interpreter.is_some() => {
                let path = select_python(
                    interpreter.as_deref().ok_or("invalid")?,
                    crate::global::interpreters(),
                )?;
                if !valid(&k, &path) {
                    return Err("invalid".into());
                }
                Some((k, Some(path)))
            }
            _ if interpreter.is_some() => return Err("invalid".into()),
            Some(k) if KEYS.contains(&k.as_str()) => {
                if reset {
                    Some((k, None))
                } else {
                    choose(&k)?.map(|path| (k, Some(path)))
                }
            }
            Some(_) => return Err("invalid".into()),
            None => None,
        };
        let mut guard = PATHS.write().map_err(|e| e.to_string())?;
        if let Some((k, value)) = change {
            if matches!(k.as_str(), "brew" | "appdir") && guard.get(&k) != value.as_ref() {
                store.invalidate()?;
            }
            let mut next = guard.clone();
            if let Some(path) = value {
                next.insert(k, path);
            } else {
                next.remove(&k);
            }
            crate::storage::write(&file().map_err(|e| e.to_string())?, &next)
                .map_err(|e| e.to_string())?;
            *guard = next;
        }
        let manual = guard.clone();
        drop(guard);
        let detected = KEYS
            .iter()
            .copied()
            .filter(|key| *key != "python3" && !manual.contains_key(*key))
            .filter_map(|key| crate::global::detected_path(key).map(|path| (key.to_owned(), path)))
            .collect();
        Ok(Locations {
            manual,
            detected,
            interpreters: crate::global::interpreters(),
            home: crate::storage::home().ok(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn default_python_must_match_a_discovered_executable() {
        let list = vec![
            "/example/python3.13".to_string(),
            "/example/python3.15".into(),
        ];
        assert!(select_python("/other/python3.13", list.clone()).is_err());
        assert_eq!(
            select_python("/example/python3.13", list).unwrap(),
            PathBuf::from("/example/python3.13")
        );
    }
    #[test]
    fn missing_explicit_path_never_selects_another_installation() {
        let mut paths = Paths::new();
        for key in ["brew", "cargo", "python3", "sdkmanager", "appdir"] {
            assert_eq!(chosen(&paths, key), Ok(None));
            paths.insert(key.to_owned(), Path::new("/dev/null").join(key));
            assert!(chosen(&paths, key).is_err());
        }
        paths.insert("npx".into(), "/dev/null/npx".into());
        assert_eq!(
            unavailable(&paths),
            ["brew", "cargo", "npx", "skills", "pip", "android"]
        );
    }
    #[test]
    fn both_standard_brew_layouts_resolve_to_their_own_prefix() {
        for (bin, root) in [
            ("/opt/homebrew/bin/brew", "/opt/homebrew"),
            ("/usr/local/bin/brew", "/usr/local"),
            ("/usr/local/Homebrew/bin/brew", "/usr/local"),
        ] {
            assert_eq!(prefix(Path::new(bin)), Path::new(root));
        }
    }
    #[test]
    fn refuses_unrelated_executables_and_unsafe_directories() {
        assert!(!valid("brew", Path::new("/bin/sh")));
        assert!(!valid("sh", Path::new("/bin/sh")));
        assert!(!valid("appdir", Path::new("/")));
        assert!(!valid("appdir", Path::new("relative")));
        assert!(valid("appdir", &std::env::temp_dir()));
    }
}
