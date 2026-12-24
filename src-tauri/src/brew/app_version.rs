use super::{Package, catalog, provider};
use serde::Serialize;
use serde_json::Value;
use std::{cmp::Ordering, collections::HashMap, fs, path::Path};

#[derive(Clone, Debug, Serialize, PartialEq)]
pub(super) struct AppVersion {
    version: String,
    build: String,
    #[serde(skip)]
    mapped: bool,
}

fn numbers(v: &str) -> Option<Vec<u64>> {
    v.split('.').map(|part| part.parse().ok()).collect()
}

fn compare(a: &str, b: &str) -> Option<Ordering> {
    let (mut a, mut b) = (numbers(a)?, numbers(b)?);
    let len = a.len().max(b.len());
    a.resize(len, 0);
    b.resize(len, 0);
    Some(a.cmp(&b))
}

pub(super) fn newer_release(current: &str, latest: &str) -> bool {
    compare(
        current.split(',').next().unwrap_or_default(),
        latest.split(',').next().unwrap_or_default(),
    ) == Some(Ordering::Less)
}

impl AppVersion {
    fn compare(&self, target: &str) -> Option<Ordering> {
        let (release, suffix) = target.split_once(',').unwrap_or((target, ""));
        if self.version == target || (self.version.is_empty() && self.build == target) {
            return Some(Ordering::Equal);
        }
        // An abbreviated marketing version cannot identify a patch.
        if self.version.split('.').count() < release.split('.').count() {
            return None;
        }
        let order = compare(&self.version, release)?;
        if order != Ordering::Equal || suffix.is_empty() {
            return Some(order);
        }
        if self.build == suffix {
            return Some(Ordering::Equal);
        }
        if self.mapped {
            return Some(order);
        }
        let build = self
            .build
            .split_once('-')
            .filter(|(code, _)| code.chars().all(|c| c.is_ascii_uppercase()))
            .map_or(self.build.as_str(), |(_, v)| v);
        compare(build, suffix)
    }
}

pub(super) fn reconcile(p: &mut Package) -> bool {
    if !p.auto_updates || p.current.is_empty() {
        return false;
    }
    let order = p
        .app_version
        .as_ref()
        .and_then(|app| app.compare(&p.latest));
    if matches!(order, Some(Ordering::Equal | Ordering::Greater)) {
        p.outdated = false;
        p.possible_update = false;
        return false;
    }
    p.possible_update = !p.outdated
        && !p.pinned
        && !matches!(p.lifecycle, Some("disabled" | "unlisted"))
        && (order == Some(Ordering::Less) || newer_release(&p.current, &p.latest));
    true
}

type Releases = HashMap<String, String>;
fn releases(data: &Value) -> Releases {
    data["content"]["item"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| {
            let build = row["build"].as_str()?;
            let version = row["version"].as_str()?;
            numbers(version)?;
            Some((build.to_owned(), version.to_owned()))
        })
        .collect()
}

// Build IDs are immutable. Fetch the public index only on a cache miss, never send local IDs.
fn studio_version(build: &str) -> Option<String> {
    let path = crate::storage::root()
        .ok()?
        .join("cache/android-studio-builds.json");
    let cached: Releases = fs::read(&path)
        .ok()
        .and_then(|data| serde_json::from_slice(&data).ok())
        .unwrap_or_default();
    if let Some(v) = cached.get(build) {
        return Some(v.clone());
    }
    if fs::metadata(&path)
        .ok()
        .and_then(|m| m.modified().ok()?.elapsed().ok())
        .is_some_and(|age| age.as_secs() < 3600)
    {
        return None;
    }
    let data = provider::download_json("https://jb.gg/android-studio-releases-list.json", "5")?;
    let mut index = releases(&data);
    if !index.is_empty() {
        index.extend(cached);
        let _ = crate::storage::write(&path, &index);
    }
    index.remove(build)
}

pub(super) fn detect(item: &Value, location: Option<&str>) -> Option<Box<AppVersion>> {
    // Homebrew reads both fields from the live Info.plist, not the installation receipt.
    let field = |key: &str| item[key].as_str().unwrap_or_default().trim().to_owned();
    let mut version = field("bundle_short_version");
    let mut build = field("bundle_version");
    if (version.is_empty() || build.is_empty())
        && let Some(path) = location.map(Path::new).filter(|p| catalog::allowed(p))
    {
        let info = crate::mac_apps::bundle_info(&path.join("Contents"));
        if version.is_empty() {
            version = info.version;
        }
        if build.is_empty() {
            build = info.build;
        }
    }
    if version.is_empty() && build.is_empty() {
        return None;
    }
    let studio = item["full_token"]
        .as_str()
        .and_then(|id| id.rsplit('/').next())
        .is_some_and(|name| name == "android-studio" || name.starts_with("android-studio@"));
    let mapped = if studio
        && build.starts_with("AI-")
        && let Some(v) = studio_version(&build)
    {
        version = v;
        true
    } else {
        false
    };
    Some(Box::new(AppVersion {
        version,
        build,
        mapped,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(version: &str, build: &str, latest: &str) -> Package {
        let mut p = Package::parse(
            &serde_json::json!({
                "full_token":"editor", "installed":"1.0", "version":latest,
                "auto_updates":true,"bundle_short_version":version,"bundle_version":build
            }),
            true,
        )
        .unwrap();
        reconcile(&mut p);
        p
    }

    #[test]
    fn current_or_newer_apps_are_not_offered_again() {
        for v in ["2.0", "2.1", "2.0.1"] {
            let mut p = check(v, "999", "2.0");
            p.outdated = true;
            reconcile(&mut p);
            assert!(!p.outdated && !p.possible_update);
            assert_eq!(p.current, "1.0");
        }
        assert!(check("1.3", "999", "2.0").possible_update);
        assert!(check("", "999", "2.0").possible_update);
        assert!(check("2.0-beta", "999", "2.0").possible_update);
        assert!(check("2.0", "99", "2.0,100").possible_update);
        assert!(!check("2.0", "101", "2.0,100").possible_update);
        assert!(check("2.0", "", "2.0,100").possible_update);
        assert!(!check("2.0", "AI-100.12", "2.0,100.12").possible_update);
    }

    #[test]
    fn self_update_skips_brew_query_and_preserves_the_receipt() {
        let mut rows = [check("2.0", "100", "2.0,100")];
        super::super::check_auto_updates(&mut rows, &mut String::new(), |_, _| {
            panic!("already current")
        })
        .unwrap();
        assert_eq!(rows[0].current, "1.0");
        assert!(!rows[0].possible_update && !rows[0].outdated);
    }

    #[test]
    fn studio_build_maps_to_release_without_assuming_a_patch() {
        let data = serde_json::json!({"content":{"item":[
            {"build":"AI-262.10968.63.2623.17261753","version":"2026.2.3.7"}
        ]}});
        let index = releases(&data);
        let mut app = AppVersion {
            version: "2026.2".into(),
            build: "AI-262.10968.63.2623.17261753".into(),
            mapped: true,
        };
        assert_eq!(app.compare("2026.2.3.7,rabbit3-patch1"), None);
        app.version = index[&app.build].clone();
        assert_eq!(
            app.compare("2026.2.3.7,rabbit3-patch1"),
            Some(Ordering::Equal)
        );
    }
}
