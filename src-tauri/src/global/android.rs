use super::{Item, journal, part, storage};
use std::{env, path::PathBuf, process::Command};

pub(super) fn program() -> Result<Command, String> {
    let home = storage::home().map_err(|e| e.to_string())?;
    let root = env::var_os("ANDROID_HOME")
        .or_else(|| env::var_os("ANDROID_SDK_ROOT"))
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| home.join("Library/Android/sdk"));
    let default = root.join("cmdline-tools/latest/bin/sdkmanager");
    let mut cmd = if let Some(path) = crate::local_paths::resolve("sdkmanager")? {
        Command::new(path)
    } else if super::availability::executable(&default) {
        Command::new(default)
    } else {
        super::program("sdkmanager")?
    };
    cmd.current_dir("/").env("LC_ALL", "C").env("LANG", "C");
    let runtime = "/Applications/Android Studio.app/Contents/jbr/Contents/Home";
    if env::var_os("JAVA_HOME").is_none() && std::path::Path::new(runtime).is_dir() {
        cmd.env("JAVA_HOME", runtime);
    }
    Ok(cmd)
}

#[derive(Default)]
struct Packages {
    installed: Vec<Item>,
    available: Vec<Item>,
}

fn valid(id: &str) -> bool {
    id.len() <= 256 && id.split(['/', ';']).all(|s| part(s) && !s.contains(".."))
}

fn parse(text: &str) -> Result<Packages, String> {
    let mut packages = Packages::default();
    let mut section = "";
    let mut recognized = false;
    for raw in text.lines() {
        let line = raw.rsplit('\r').next().unwrap_or("").trim();
        if line.ends_with(':') {
            section = match line.to_ascii_lowercase().as_str() {
                "installed packages:" => "installed",
                "available packages:" => "available",
                "available updates:" => "updates",
                _ => "",
            };
            recognized |= !section.is_empty();
            continue;
        }
        let fields: Vec<_> = if line.contains('|') {
            line.split('|').map(str::trim).collect()
        } else {
            line.split_whitespace().collect()
        };
        let [id, version, tail @ ..] = fields.as_slice() else {
            continue;
        };
        if !valid(id) || !version.starts_with(|c: char| c.is_ascii_digit()) {
            continue;
        }
        let mut row = Item {
            id: id.to_string(),
            name: id.to_string(),
            detail: tail.first().map_or_else(String::new, |s| {
                if line.contains('|') {
                    s.to_string()
                } else {
                    tail.join(" ")
                }
            }),
            managed: !id.starts_with("cmdline-tools/latest")
                && !id.starts_with("cmdline-tools;latest"),
            ..Item::default()
        };
        match section {
            "installed" => {
                row.current = version.to_string();
                packages.installed.push(row);
            }
            "available" => {
                row.latest = version.to_string();
                packages.available.push(row);
            }
            "updates" => {
                if let Some(latest) = tail.first()
                    && let Some(p) = packages
                        .installed
                        .iter_mut()
                        .find(|p| p.id == *id && p.current == *version)
                {
                    p.latest = latest.to_string();
                }
            }
            _ => {}
        }
    }
    if !recognized {
        return Err("invalid".into());
    }
    for p in &mut packages.installed {
        if let Some(other) = packages
            .available
            .iter()
            .find(|r| r.id == p.id && r.latest != p.current)
            && version(&other.latest) > version(&p.current)
        {
            p.latest.clone_from(&other.latest);
        }
        p.upgradable = p.managed && !p.latest.is_empty();
    }
    Ok(packages)
}
fn version(s: &str) -> Vec<u64> {
    s.split('.').map_while(|n| n.parse().ok()).collect()
}

fn query(all: bool) -> Result<Packages, String> {
    let result = journal::query(
        program()?.arg(if all { "--list" } else { "--list_installed" }),
        120,
    )
    .map_err(|e| e.to_string())?;
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr).into_owned());
    }
    parse(&String::from_utf8_lossy(&result.stdout))
}
pub(super) fn list(updates: bool) -> Result<Vec<Item>, String> {
    Ok(query(updates)?.installed)
}
pub(super) fn search(q: &str) -> Result<Vec<Item>, String> {
    let needle = q.to_lowercase().replace(';', "/");
    Ok(query(true)?
        .available
        .into_iter()
        .filter(|p| {
            p.id.to_lowercase().replace(';', "/").contains(&needle)
                || p.detail.to_lowercase().contains(&needle)
        })
        .collect())
}
fn plan(packages: &Packages, op: &str, id: &str) -> Result<&'static str, String> {
    if !valid(id) {
        return Err("invalid".into());
    }
    let current = packages.installed.iter().find(|item| item.id == id);
    match op {
        "install"
            if current.is_none() && packages.available.iter().any(|p| p.id == id && p.managed) =>
        {
            Ok("--install")
        }
        "upgrade" if current.is_some_and(|p| p.upgradable) => Ok("--install"),
        "remove" if current.is_some_and(|p| p.managed) => Ok("--uninstall"),
        _ => Err("stale".into()),
    }
}
pub(super) fn action(
    op: &str,
    id: &str,
    confirmed: Option<&str>,
    versions: Option<&[String; 2]>,
) -> Result<String, String> {
    let packages = query(op != "remove")?;
    let flag = plan(&packages, op, id)?;
    if op == "upgrade" && confirmed.is_some() {
        super::verify_upgrade(&packages.installed, id, versions)?;
    }
    let display = format!("sdkmanager {flag} \"{id}\"");
    let Some(expected) = confirmed else {
        return Ok(display);
    };
    if expected != display || journal::active() {
        return Err("stale".into());
    }
    let mut cmd = program()?;
    cmd.args([flag, id]);
    let output = journal::tracked_checked(&mut cmd, display, |out| {
        let text = format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        )
        .to_ascii_lowercase();
        if text.contains("not accepted")
            || text.contains("licenses have not been accepted")
            || text.contains("license not agreed")
        {
            return Err(std::io::Error::other("sdkLicense"));
        }
        Ok(())
    })
    .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(String::new())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).into_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn modern_and_legacy_sdk_tables() {
        let packages=parse("Installed packages:\n  platform-tools   36.0.0   Android SDK Platform-Tools\nAvailable packages:\n  platform-tools  37.0.3   Android SDK Platform-Tools\n  platforms/android-36   2.0.0   Android SDK Platform 36").unwrap();
        assert_eq!(packages.installed[0].latest, "37.0.3");
        assert_eq!(
            plan(&packages, "upgrade", "platform-tools").unwrap(),
            "--install"
        );
        assert_eq!(
            plan(&packages, "install", "platforms/android-36").unwrap(),
            "--install"
        );
        assert!(plan(&packages, "install", "platforms/android-99").is_err());
        let old=parse("Installed packages:\n Path | Version | Description | Location\n platforms;android-34 | 2 | Android SDK Platform | platforms/android-34\nAvailable Updates:\n platforms;android-34 | 2 | 3").unwrap();
        assert_eq!(old.installed[0].latest, "3");
        assert_eq!(
            plan(&old, "remove", "platforms;android-34").unwrap(),
            "--uninstall"
        );
        assert!(!valid("--uninstall"));
        assert!(!valid("../outside"));
    }
}
