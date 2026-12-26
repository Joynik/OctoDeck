use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    io::Read,
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
};

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn architectures_are_conservative() {
        assert_eq!(arch(&[]), "unknown");
        let mut thin = vec![0xcf, 0xfa, 0xed, 0xfe, 7, 0, 0, 1];
        thin.resize(32, 0);
        assert_eq!(arch(&thin), "intel");
        thin[4] = 12;
        assert_eq!(arch(&thin), "arm64");
        let mut fat = vec![0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 2, 1, 0, 0, 7];
        fat.resize(28, 0);
        fat.extend([1, 0, 0, 12]);
        fat.resize(48, 0);
        assert_eq!(arch(&fat), "universal");
        assert_eq!(arch(&fat[..30]), "unknown");
    }
    #[test]
    fn roots_do_not_duplicate_one_bundle() {
        let root = std::env::temp_dir().join(format!("octodeck-apps-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        for name in ["A.app", "B.app"] {
            let dir = root.join(name).join("Contents");
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join("Info.plist"),r#"<plist version="1.0"><dict><key>CFBundleIdentifier</key><string>org.demo</string></dict></plist>"#).unwrap();
        }
        let apps = scan(&[root.clone(), root.clone()]);
        assert_eq!(apps.len(), 2);
        assert!(apps.iter().all(|a| a.bundle == "org.demo"));
        fs::remove_dir_all(root).unwrap();
    }
}

fn arch(bytes: &[u8]) -> &'static str {
    let mut arm = false;
    let mut intel = false;
    let mut cpu = |code: u32| match code {
        0x0100000c => arm = true,
        0x01000007 | 7 => intel = true,
        _ => {}
    };
    let Some(header) = bytes.get(..8) else {
        return "unknown";
    };
    let word = |v: &[u8]| u32::from_be_bytes([v[0], v[1], v[2], v[3]]);
    match word(header) {
        0xcffaedfe | 0xcefaedfe if bytes.len() >= 28 => cpu(word(&header[4..]).swap_bytes()),
        magic @ (0xcafebabe | 0xcafebabf) => {
            let size = if magic == 0xcafebabe { 20 } else { 32 };
            let n = word(&header[4..]) as usize;
            if n > 32 || bytes.len() < 8 + n * size {
                return "unknown";
            }
            for slice in bytes[8..].chunks_exact(size).take(n) {
                cpu(word(slice));
            }
        }
        _ => {}
    }
    match (arm, intel) {
        (true, true) => "universal",
        (true, false) => "arm64",
        (false, true) => "intel",
        _ => "unknown",
    }
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub(crate) struct Info {
    #[serde(rename = "CFBundleIdentifier")]
    bundle: String,
    #[serde(rename = "CFBundleExecutable")]
    exe: String,
    #[serde(rename = "CFBundleShortVersionString")]
    pub(crate) version: String,
    #[serde(rename = "CFBundleVersion")]
    pub(crate) build: String,
}

#[derive(Serialize)]
pub(crate) struct App {
    path: PathBuf,
    name: String,
    bundle: String,
    version: String,
    architecture: &'static str,
    receipt: bool,
}
pub(crate) fn prefix(path: &Path, limit: u64) -> Option<Vec<u8>> {
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file() {
        return None;
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(limit)
        .read_to_end(&mut bytes)
        .ok()?;
    Some(bytes)
}
pub(crate) fn bundle_info(contents: &Path) -> Info {
    if contents.is_symlink() {
        return Info::default();
    }
    prefix(&contents.join("Info.plist"), 2_097_152)
        .and_then(|b| plist::from_bytes(&b).ok())
        .unwrap_or_default()
}
fn inspect(path: PathBuf) -> Option<App> {
    let name = path.file_stem()?.to_str()?.to_owned();
    let contents = path.join("Contents");
    if contents.is_symlink() {
        return None;
    }
    let info = bundle_info(&contents);
    let bin = contents.join("MacOS");
    let architecture =
        if !bin.is_symlink() && Path::new(&info.exe).file_name() == Some(info.exe.as_ref()) {
            prefix(&bin.join(info.exe), 1032).map_or("unknown", |b| arch(&b))
        } else {
            "unknown"
        };
    Some(App {
        path,
        name,
        bundle: info.bundle,
        version: if info.version.is_empty() {
            info.build
        } else {
            info.version
        },
        architecture,
        receipt: contents.join("_MASReceipt/receipt").is_file(),
    })
}
fn scan(roots: &[PathBuf]) -> Vec<App> {
    let mut seen = HashSet::new();
    let mut apps: Vec<_> = roots
        .iter()
        .filter_map(|dir| dir.read_dir().ok())
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if path.extension()? != "app" || !entry.file_type().ok()?.is_dir() {
                return None;
            }
            let meta = entry.metadata().ok()?;
            if !seen.insert((meta.dev(), meta.ino())) {
                return None;
            }
            inspect(path)
        })
        .collect();
    apps.sort_by_cached_key(|a| a.name.to_lowercase());
    apps
}
#[tauri::command]
pub(crate) async fn mac_apps() -> Result<Vec<App>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut roots = crate::brew::catalog::roots();
        roots.push("/System/Applications".into());
        roots.push("/System/Applications/Utilities".into());
        roots.push("/Applications/Utilities".into());
        scan(&roots)
    })
    .await
    .map_err(|e| e.to_string())
}
