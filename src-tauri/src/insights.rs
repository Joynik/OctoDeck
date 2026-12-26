use crate::{global, local_paths, storage};
use serde::Serialize;
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    os::unix::fs::{MetadataExt, PermissionsExt},
    path::{Path, PathBuf},
};

#[tauri::command]
pub(crate) async fn manager_paths(
    installed: Vec<String>,
    python: Option<String>,
) -> Result<BTreeMap<String, PathBuf>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut paths = BTreeMap::new();
        for name in installed {
            let path = match name.as_str() {
                "brew" => local_paths::brew().ok(),
                "pip" => {
                    let options = global::interpreters();
                    options
                        .iter()
                        .find(|p| Some(*p) == python.as_ref())
                        .or_else(|| options.first())
                        .map(PathBuf::from)
                }
                "android" => global::detected_path("sdkmanager"),
                "skills" => global::detected_path("npx"),
                "bunx" => global::detected_path("bun"),
                "npm" | "npx" | "pipx" | "mas" | "uv" | "uvx" | "go" | "dart" | "cargo"
                | "rustup" | "bun" | "pnpm" | "mise" | "ollama" => global::detected_path(&name),
                _ => None,
            };
            if let Some(path) = path {
                paths.insert(name, path);
            }
        }
        paths
    })
    .await
    .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub(crate) struct CopyInfo {
    path: PathBuf,
    target: PathBuf,
    bytes: u64,
    first: bool,
}
fn scan(dirs: &[PathBuf], path_length: usize) -> BTreeMap<String, Vec<CopyInfo>> {
    let mut found = BTreeMap::<String, Vec<CopyInfo>>::new();
    let mut seen = HashSet::new();
    let mut roots = HashSet::new();
    for (i, dir) in dirs.iter().enumerate() {
        if !dir.is_absolute() || !roots.insert(dir) {
            continue;
        }
        let Ok(files) = fs::read_dir(dir) else {
            continue;
        };
        for entry in files.flatten() {
            let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
                continue;
            };
            if name.starts_with('.') || name.chars().any(char::is_control) {
                continue;
            }
            let path = entry.path();
            let Ok(meta) = path.metadata() else { continue };
            if !meta.is_file()
                || meta.permissions().mode() & 0o111 == 0
                || !seen.insert((name.clone(), meta.dev(), meta.ino()))
            {
                continue;
            }
            let list = found.entry(name).or_default();
            list.push(CopyInfo {
                target: path.canonicalize().unwrap_or_else(|_| path.clone()),
                path,
                bytes: meta.blocks().saturating_mul(512),
                first: i < path_length && list.is_empty(),
            });
        }
    }
    found.retain(|_, v| v.len() > 1);
    found
}
fn add_versions(dirs: &mut Vec<PathBuf>, root: &Path) {
    for dir in fs::read_dir(root).into_iter().flatten().flatten() {
        if dir.file_type().is_ok_and(|ty| ty.is_dir()) {
            dirs.push(dir.path().join("bin"));
        }
    }
}
#[tauri::command]
pub(crate) async fn command_conflicts() -> Result<BTreeMap<String, Vec<CopyInfo>>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut dirs = std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default())
            .filter(|d| d.is_absolute())
            .collect::<Vec<_>>();
        let path_length = dirs.len();
        let home = storage::home().map_err(|e| e.to_string())?;
        dirs.push(local_paths::brew_prefix().join("bin"));
        for sub in [
            ".local/bin",
            ".bun/bin",
            "Library/pnpm",
            ".pub-cache/bin",
            ".pyenv/shims",
        ] {
            dirs.push(home.join(sub));
        }
        for (key, sub) in [("cargo", ".cargo/bin"), ("go", "go/bin")] {
            if !global::access::blocked(key) {
                dirs.push(home.join(sub));
            }
        }
        for tool in fs::read_dir(home.join(".local/share/mise/installs"))
            .into_iter()
            .flatten()
            .flatten()
        {
            if tool.file_type().is_ok_and(|ty| ty.is_dir()) {
                add_versions(&mut dirs, &tool.path());
            }
        }
        add_versions(&mut dirs, &home.join(".pyenv/versions"));
        Ok(scan(&dirs, path_length))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[test]
fn executable_priority_deduplicates_aliases_and_distinguishes_off_path_copies() {
    use std::os::unix::fs::symlink;
    let root = std::env::temp_dir().join(format!(
        "octodeck-paths-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let dirs = ["first", "alias", "last"].map(|dir| root.join(dir));
    for dir in &dirs {
        fs::create_dir_all(dir).unwrap();
    }
    for dir in [&dirs[0], &dirs[2]] {
        let file = dir.join("demo");
        fs::write(&file, "fixture").unwrap();
        fs::set_permissions(file, fs::Permissions::from_mode(0o700)).unwrap();
    }
    symlink(dirs[0].join("demo"), dirs[1].join("demo")).unwrap();
    let result = scan(&dirs, 2);
    fs::remove_dir_all(root).unwrap();
    let rows = &result["demo"];
    assert_eq!(rows.len(), 2);
    assert!(rows[0].first && !rows[1].first);
}
