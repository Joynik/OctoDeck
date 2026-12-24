use super::{android, availability, journal, program, python};
use std::{collections::BTreeMap, fs, path::Path, process::Command};

fn number(raw: &str) -> Option<String> {
    raw.split_whitespace().find_map(|word| {
        let v = word.trim_start_matches("go").trim_start_matches('v');
        (v.len() <= 64
            && v.as_bytes().first()?.is_ascii_digit()
            && v.contains('.')
            && v.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b".-+_".contains(&b)))
        .then(|| v.to_owned())
    })
}

fn read(cmd: &mut Command) -> Option<String> {
    cmd.current_dir("/")
        .env("COREPACK_ENABLE_NETWORK", "0")
        .env("npm_config_offline", "true")
        .env("GOTOOLCHAIN", "local")
        .env("HOMEBREW_NO_AUTO_UPDATE", "1")
        .env("HOMEBREW_NO_ANALYTICS", "1")
        .env("RUSTUP_AUTO_INSTALL", "0")
        .env("MISE_OFFLINE", "1")
        .env("DART_SUPPRESS_ANALYTICS", "true");
    let out = journal::query(cmd, 4).ok()?;
    if !out.status.success() {
        return None;
    }
    number(&String::from_utf8_lossy(&out.stdout))
        .or_else(|| number(&String::from_utf8_lossy(&out.stderr)))
}

fn revision(text: &str) -> Option<String> {
    text.lines()
        .find_map(|line| number(line.strip_prefix("Pkg.Revision=")?))
}

fn version(name: &str) -> Option<String> {
    match name {
        "brew" => read(Command::new(crate::local_paths::brew().ok()?).arg("--version")),
        "android" => {
            let cmd = android::program().ok()?;
            let path = Path::new(cmd.get_program()).canonicalize().ok()?;
            let text =
                fs::read_to_string(path.parent()?.parent()?.join("source.properties")).ok()?;
            revision(&text)
        }
        "ollama" => availability::server_version()
            .as_deref()
            .and_then(number)
            .or_else(|| {
                read(
                    Command::new("/usr/bin/plutil")
                        .args(["-extract", "CFBundleShortVersionString", "raw"])
                        .arg(availability::app()?.join("Contents/Info.plist")),
                )
            })
            .or_else(|| read(program("ollama").ok()?.arg("--version"))),
        "dart" => {
            let mut cmd = program("dart").ok()?;
            let path = Path::new(cmd.get_program()).canonicalize().ok()?;
            let dir = path.parent()?;
            if dir.join("flutter").is_file() {
                return number(&fs::read_to_string(dir.join("cache/dart-sdk/version")).ok()?);
            }
            read(cmd.arg("--version"))
        }
        "go" => read(program("go").ok()?.arg("version")),
        "rustup" | "cargo" | "pipx" | "uv" | "uvx" | "npm" | "npx" | "pnpm" | "bun" | "mise"
        | "mas" => read(program(name).ok()?.arg("--version")),
        _ => None,
    }
}

type Versions = BTreeMap<&'static str, String>;

fn collect(installed: &[String], selected: Option<&str>) -> Versions {
    let has = |key: &str| installed.iter().any(|m| m == key);
    let mut versions: Versions = std::thread::scope(|scope| {
        let jobs = [
            "brew", "android", "ollama", "dart", "go", "cargo", "rustup", "pipx", "uv", "uvx",
            "npm", "npx", "pnpm", "bun", "mise", "mas",
        ]
        .into_iter()
        .filter(|key| has(key) || (*key == "npx" && has("skills")))
        .map(|key| scope.spawn(move || version(key).map(|v| (key, v))))
        .collect::<Vec<_>>();
        let mut versions = Versions::new();
        if has("pip") {
            let paths = python::interpreters();
            if let Some(path) = paths
                .iter()
                .find(|p| Some(p.as_str()) == selected)
                .or_else(|| paths.first())
            {
                if let Some(v) = read(python::pip(path).arg("--version")) {
                    versions.insert("pip", v);
                }
                if let Some(v) = read(Command::new(path).args(["-I", "-B", "--version"])) {
                    versions.insert("python", v);
                }
            }
        }
        versions.extend(jobs.into_iter().filter_map(|job| job.join().ok().flatten()));
        versions
    });
    if has("bunx")
        && let Some(v) = versions.get("bun").cloned()
    {
        versions.insert("bunx", v);
    }
    if has("skills")
        && let Some(v) = versions.get("npx")
    {
        versions.insert("skills", format!("npx {v}"));
    }
    versions
}

#[tauri::command]
pub(crate) async fn manager_versions(
    installed: Vec<String>,
    python: Option<String>,
) -> Result<Versions, String> {
    tauri::async_runtime::spawn_blocking(move || collect(&installed, python.as_deref()))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn extracts_local_versions_without_platform_or_build_dates() {
        for (line, expected) in [
            ("Homebrew 7.0.22-56-g89e6b9c", "7.0.22-56-g89e6b9c"),
            ("cargo 1.100.1 (3acc79c0c 2026-11-05)", "1.100.1"),
            ("go version go1.27.5 darwin/arm64", "1.27.5"),
            ("pip 25.1 from /lib (python 3.13)", "25.1"),
            ("Warning: client version is 0.40.25", "0.40.25"),
            ("v12.2.3", "12.2.3"),
        ] {
            assert_eq!(number(line).as_deref(), Some(expected));
        }
        assert_eq!(
            revision("Pkg.Path=x\nPkg.Revision=24.0\n").as_deref(),
            Some("24.0")
        );
        assert_eq!(number("tool unavailable"), None);
        assert_eq!(version("/tmp/unknown"), None);
    }
}
