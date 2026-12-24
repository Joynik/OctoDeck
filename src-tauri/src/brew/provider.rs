// Replace this adapter to change catalog providers. No package commands use its data.
use super::valid;
use serde::Serialize;
use serde_json::Value;
use std::{collections::HashMap, fs, process::Command};

const RELEASE: &str = "https://github.com/alielsokary/CaskFlow/releases/latest/download";
const ICONS: &str = "https://raw.githubusercontent.com/alielsokary/CaskFlow/icons";
const _LICENSE: &str = include_str!("../../data/CaskFlow-LICENSE.txt");

#[derive(Clone, Serialize, Default)]
pub(crate) struct Metadata {
    groups: Vec<String>,
    icon: Option<String>,
}
type Catalog = HashMap<String, Metadata>;

pub(super) fn download_json(url: &str, timeout: &str) -> Option<Value> {
    let out = Command::new("/usr/bin/curl")
        .args([
            "-q",
            "-fsSL",
            "--proto",
            "=https",
            "--max-redirs",
            "4",
            "--max-time",
            timeout,
            "--max-filesize",
            "8388608",
        ])
        .arg(url)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    serde_json::from_slice(&out.stdout).ok()
}

fn asset(file: &str, field: &str, version: u8, bundled: &[u8], refresh: bool) -> Value {
    let compatible = |v: &Value| {
        v["version"] == version
            && v[field].as_object().is_some_and(|m| !m.is_empty())
            && v["generatedDate"].is_string()
    };
    let path = crate::storage::root()
        .ok()
        .map(|p| p.join("cache/caskflow").join(file));
    let cached = path
        .as_ref()
        .and_then(|p| fs::read(p).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .filter(compatible);
    let seed: Value = serde_json::from_slice(bundled).unwrap_or_default();
    let date = |v: &Value| v["generatedDate"].as_str().unwrap_or_default().to_owned();
    let current = cached.filter(|v| date(v) >= date(&seed)).unwrap_or(seed);
    let fresh = path
        .as_ref()
        .and_then(|p| fs::metadata(p).ok()?.modified().ok()?.elapsed().ok())
        .is_some_and(|age| age.as_secs() < 86400);
    if refresh
        && !fresh
        && let Some(remote) = download_json(&format!("{RELEASE}/{file}"), "15").filter(compatible)
        && date(&remote) >= date(&current)
    {
        if let Some(p) = path {
            let _ = crate::storage::write(&p, &remote);
        }
        return remote;
    }
    current
}

fn merge(result: &mut Catalog, data: &Value, taps: bool) {
    let (items, icons, prefix) = if taps {
        ("casks", "iconCasks", "taps/")
    } else {
        ("tokenToCategory", "iconTokens", "")
    };
    let accepted = |id: &str| valid(id) && id.split('/').count() == if taps { 3 } else { 1 };
    for (id, item) in data[items].as_object().into_iter().flatten() {
        if !accepted(id) {
            continue;
        }
        let Some(primary) = item["primary"].as_str().filter(|s| *s != "ai") else {
            continue;
        };
        let mut groups = vec![primary.to_owned()];
        for tag in item["secondary"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .take(2)
        {
            if !groups.iter().any(|s| s == tag) {
                groups.push(tag.to_owned());
            }
        }
        result.entry(id.clone()).or_default().groups = groups;
    }
    if taps {
        for (id, target) in data["sameAs"].as_object().into_iter().flatten() {
            if accepted(id)
                && let Some(token) = target.as_str()
                && !token.contains('/')
                && let Some(meta) = result.get(token).cloned()
            {
                result.insert(id.clone(), meta);
            }
        }
    }
    for id in data[icons]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|s| accepted(s))
    {
        result.entry(id.to_owned()).or_default().icon = Some(format!("{ICONS}/{prefix}{id}.png"));
    }
}

#[tauri::command]
pub(crate) async fn catalog_metadata(refresh: bool) -> Result<Catalog, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut result = Catalog::new();
        merge(
            &mut result,
            &asset(
                "categories.json",
                "tokenToCategory",
                2,
                include_bytes!("../../data/categories.json"),
                refresh,
            ),
            false,
        );
        merge(
            &mut result,
            &asset(
                "tap-categories.json",
                "casks",
                1,
                include_bytes!("../../data/tap-categories.json"),
                refresh,
            ),
            true,
        );
        result
    })
    .await
    .map_err(|e| e.to_string())
}

pub(super) fn added_dates() -> Result<Value, String> {
    let mut data = asset("added_dates.json", "tokenAddedDates", 1, b"null", true);
    data.get_mut("tokenAddedDates")
        .filter(|v| v.is_object())
        .map(Value::take)
        .ok_or_else(|| "offline".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bundled_catalog_and_tap_aliases() {
        let mut result = Catalog::new();
        let seed = serde_json::from_slice(include_bytes!("../../data/categories.json")).unwrap();
        merge(&mut result, &seed, false);
        assert_eq!(result["chatgpt"].groups, ["productivity", "ai"]);
        assert!(result["firefox"].icon.is_some());
        merge(
            &mut result,
            &serde_json::json!({"sameAs":{"a/b/browser":"firefox"},"iconCasks":["a/b/demo","a/b/..","../bad"]}),
            true,
        );
        assert_eq!(result["a/b/browser"].groups, ["browsers"]);
        assert!(
            result["a/b/demo"]
                .icon
                .as_ref()
                .unwrap()
                .ends_with("/taps/a/b/demo.png")
        );
        assert!(!result.contains_key("a/b/.."));
    }
}
