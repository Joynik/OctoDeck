use super::{Manager, Manager::*, part, valid};
use crate::brew::{
    catalog::{fetch, website},
    github_repository,
};
use serde_json::{Value, json};
use std::collections::BTreeMap;

fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or_default()
}
fn rows(v: &Value) -> impl Iterator<Item = &Value> {
    v.as_array().into_iter().flatten()
}
fn links(result: &mut Value, home: &str, docs: &str, repository: &str) {
    for (key, address) in [("home", home), ("docs", docs)] {
        if let Ok(url) = website(address) {
            result[key] = json!(url.as_str());
        }
    }
    let normalized = repository
        .trim_start_matches("git+")
        .replace("git@github.com : ", "https://github.com/");
    let repo = [normalized.as_str(), home, docs]
        .iter()
        .find_map(|s| github_repository(&tauri::Url::parse(s).ok()?));
    result["repo"] = json!(repo);
}
fn npm(data: &Value, name: &str, version: &str) -> Result<Value, String> {
    let latest = text(&data["dist-tags"], "latest");
    let selected = if version.is_empty() { latest } else { version };
    let v = &data["versions"][selected];
    if text(v, "name") != name || text(v, "version") != selected {
        return Err("offlineFeed".into());
    }
    let mut versions = data["versions"]
        .as_object()
        .ok_or("format")?
        .keys()
        .collect::<Vec<_>>();
    versions.sort_by_key(|key| std::cmp::Reverse(text(&data["time"], key)));
    let deps = v["dependencies"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(k, x)| format!("{k} {}", x.as_str().unwrap_or_default()))
        .collect::<Vec<_>>();
    let mut result = json!({
        "url":format!("https://www.npmjs.com/package/{name}"),
        "latest": latest,
        "date": data["time"][latest],
        "deprecated":v["deprecated"].as_str(),"description": v["description"].as_str(),
        "author": v["author"].as_str().or_else(||v["author"]["name"].as_str()),
        "license": v["license"].as_str().or_else(||v["license"]["type"].as_str()),
        "runtime": v["engines"]["node"].as_str(),
        "bytes": v["dist"]["unpackedSize"].as_u64(),
        "dependencies": deps,
        "versions": versions});
    let home = text(v, "homepage");
    links(
        &mut result,
        home,
        text(v, "documentation"),
        v["repository"]
            .as_str()
            .unwrap_or_else(|| text(&v["repository"], "url")),
    );
    if result["docs"].is_null() {
        result["docs"] = json!(format!(
            "https://www.npmjs.com/package/{name}?activeTab=readme"
        ));
    }
    Ok(result)
}
fn advisory_ids(data: &Value) -> Option<Vec<&str>> {
    data["vulnerabilities"]
        .as_array()?
        .iter()
        .filter(|row| row["withdrawn"].is_null())
        .map(|row| {
            row["id"]
                .as_str()
                .filter(|id| !id.is_empty() && id.len() <= 128)
        })
        .collect()
}
#[test]
fn unavailable_is_distinct_from_no_advisories() {
    assert_eq!(advisory_ids(&json!({})), None);
    assert_eq!(advisory_ids(&json!({"vulnerabilities":[{}]})), None);
    assert_eq!(advisory_ids(&json!({"vulnerabilities":[]})), Some(vec![]));
    assert_eq!(
        advisory_ids(
            &json!({"vulnerabilities":[{"id":"PYSEC-1"},{"id":"OLD","withdrawn":"2025"}]})
        ),
        Some(vec!["PYSEC-1"])
    );
}
fn python(data: &Value, name: &str, version: &str) -> Result<Value, String> {
    let latest = text(&data["info"], "version");
    let older = if !version.is_empty() && version != latest {
        Some(fetch(&format!(
            "https://pypi.org/pypi/{name}/{version}/json"
        ))?)
    } else {
        None
    };
    let selected = older.as_ref().unwrap_or(data);
    let info = &selected["info"];
    let urls = &info["project_urls"];
    let get = |keys: &[&str]| {
        urls.as_object()
            .into_iter()
            .flatten()
            .find(|(k, _)| keys.iter().any(|a| a.eq_ignore_ascii_case(k)))
            .and_then(|(_, v)| v.as_str())
            .unwrap_or_default()
    };
    let mut versions = data["releases"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, files)| rows(files).any(|f| f["yanked"] != true))
        .collect::<Vec<_>>();
    versions.sort_by_cached_key(|(_, files)| {
        std::cmp::Reverse(text(&files[0], "upload_time").to_owned())
    });
    let versions = versions.into_iter().map(|(v, _)| v).collect::<Vec<_>>();
    let mut result = json!({
        "url":format!("https://pypi.org/project/{name}/"),
        "latest": latest,
        "date": data["urls"][0]["upload_time"],
        "yanked":info["yanked"].as_bool(),
        "advisories":advisory_ids(selected),
        "checked":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).ok().map(|d|d.as_millis()),
        "description": info["summary"].as_str(),
        "author": info["author"].as_str(),
        "license": info["license_expression"].as_str().or_else(||info["license"].as_str().filter(|s|s.len()<100)),
        "runtime": info["requires_python"].as_str(),
        "dependencies": rows(&info["requires_dist"]).filter_map(Value::as_str).collect::<Vec<_>>(),
        "versions": versions});
    let home = get(&["homepage", "home"]);
    links(
        &mut result,
        if home.is_empty() {
            text(info, "home_page")
        } else {
            home
        },
        get(&["documentation", "docs"]),
        get(&["repository", "source", "source code", "github", "code"]),
    );
    Ok(result)
}
fn cargo(data: &Value, name: &str, version: &str) -> Result<Value, String> {
    let krate = &data["crate"];
    let latest = krate["max_stable_version"]
        .as_str()
        .unwrap_or_else(|| text(krate, "max_version"));
    let selected = if version.is_empty() { latest } else { version };
    if !safe_version(selected) {
        return Err("format".into());
    }
    let find = |n: &str| rows(&data["versions"]).find(|v| v["num"] == n);
    let v = find(selected).ok_or("offlineFeed")?;
    let deps = fetch(&format!(
        "https://crates.io/api/v1/crates/{name}/{selected}/dependencies"
    ))
    .ok();
    let mut result = json!({
        "url":format!("https://crates.io/crates/{name}"),
        "date": find(latest).map(|x|text(x,"created_at")),
        "latest": latest,
        "yanked":v["yanked"].as_bool(),"description": krate["description"].as_str(),
        "license": v["license"].as_str(),
        "runtime": v["rust_version"].as_str(),
        "bytes": v["crate_size"].as_u64(),
        "dependencies": deps.map(|d|rows(&d["dependencies"]).filter(|x|x["kind"]=="normal").map(|x|format!("{} {}",text(x,"crate_id"),text(x,"req"))).collect::<Vec<_>>()),
        "versions": rows(&data["versions"]).filter(|x|x["yanked"]!=true).filter_map(|x|x["num"].as_str()).collect::<Vec<_>>()});
    links(
        &mut result,
        text(krate, "homepage"),
        krate["documentation"]
            .as_str()
            .unwrap_or(&format!("https://docs.rs/{name}/{selected}/")),
        text(krate, "repository"),
    );
    Ok(result)
}
fn safe_version(v: &str) -> bool {
    !v.is_empty()
        && v.len() < 128
        && v.starts_with(|c: char| c.is_ascii_alphanumeric())
        && v.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-+!".contains(&b))
}
fn info(m: Manager, name: &str, version: &str) -> Result<Value, String> {
    if !valid(m, name) || (!version.is_empty() && !safe_version(version)) {
        return Err("invalid".into());
    }
    match m {
        Npm => {
            let base = format!("https://registry.npmjs.org/{}", name.replace('/', "%2F"));
            if let Ok(data) = fetch(&base) {
                return npm(&data, name, version);
            }
            // Large packuments may exceed the response limit. Request only the selected manifest.
            let latest = fetch(&format!("{base}/latest"))?;
            let tag = text(&latest, "version");
            if !safe_version(tag) {
                return Err("format".into());
            }
            let selected = if version.is_empty() { tag } else { version };
            let v = if selected == tag {
                &latest
            } else {
                &fetch(&format!("{base}/{selected}"))?
            };
            let mut result = npm(
                &json!({"dist-tags":{"latest":tag},
        "versions": {(selected):v}}),
                name,
                version,
            )?;
            result["versions"] = json!([]);
            Ok(result)
        }
        Cargo => cargo(
            &fetch(&format!("https://crates.io/api/v1/crates/{name}"))?,
            name,
            version,
        ),
        Uv => python(
            &fetch(&format!("https://pypi.org/pypi/{name}/json"))?,
            name,
            version,
        ),
        _ => Err("invalid".into()),
    }
}
#[tauri::command]
pub(crate) async fn registry_info(
    manager: Manager,
    name: String,
    version: String,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || info(manager, &name, &version))
        .await
        .map_err(|e| e.to_string())?
}
fn stats(source: &str, name: &str) -> Result<Value, String> {
    let mut days = BTreeMap::<String, u64>::new();
    match source {
        "github"
            if name
                .split_once('/')
                .is_some_and(|(a, b)| part(a) && part(b)) =>
        {
            let d = crate::github::repo(name, false)?;
            return Ok(json!({"stars":d["stargazers_count"].as_u64(),
        "issues": d["open_issues_count"].as_u64(),"forks":d["forks_count"].as_u64(),"pushed":d["pushed_at"].as_str()}));
        }
        "npm" if valid(Npm, name) => {
            let d = fetch(&format!(
                "https://api.npmjs.org/downloads/range/last-year/{}",
                name.replace('/', "%2F")
            ))?;
            for row in rows(&d["downloads"]) {
                days.insert(
                    text(row, "day").to_string(),
                    row["downloads"].as_u64().ok_or("format")?,
                );
            }
        }
        "cargo" if valid(Cargo, name) => {
            let d = fetch(&format!("https://crates.io/api/v1/crates/{name}/downloads"))?;
            for row in rows(&d["version_downloads"]).chain(rows(&d["meta"]["extra_downloads"])) {
                *days.entry(text(row, "date").to_owned()).or_default() +=
                    row["downloads"].as_u64().unwrap_or_default();
            }
        }
        _ => return Err("invalid".into()),
    }
    if days.is_empty() {
        return Err("offlineFeed".into());
    }
    Ok(json!({"days":days}))
}
#[tauri::command]
pub(crate) async fn registry_stats(source: String, name: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || stats(&source, &name))
        .await
        .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pinned_metadata_uses_selected_manifest() {
        let data = json!({"dist-tags":{"latest" : "2.0.0"},
        "versions": {"1.0.0":{"name" : "@a/b",
        "version": "1.0.0",
        "license": "MIT",
        "repository": {"url" : "git+https://github.com/a/b.git"},
        "homepage": "javascript:test"},"2.0.0":{"license" : "ISC"}}});
        let p = npm(&data, "@a/b", "1.0.0").unwrap();
        assert_eq!(p["latest"], "2.0.0");
        assert_eq!(p["license"], "MIT");
        assert_eq!(p["repo"], "a/b");
        assert!(p["home"].is_null());
        assert!(npm(&data, "@a/b", "0.1.0").is_err());
    }
    #[test]
    fn only_public_registry_paths() {
        assert!(info(Npm, "@scope/../x", "").is_err());
        assert!(info(Uv, "ruff", "../x").is_err());
        assert!(stats("github", "a/b/issues").is_err());
    }
}

#[test]
fn pypi_excludes_yanked_releases() {
    let d = json!({"info":{"version" : "2",
        "project_urls": {"Source" : "https://github.com/a/pkg",
        "Docs": "https://docs.example.org"}},
        "releases": {"1":[{"yanked":true}],
        "2": [{"upload_time" : "2026-01-01"}]}});
    let v = python(&d, "pkg", "").unwrap();
    assert_eq!(v["versions"], json!(["2"]));
    assert_eq!(v["repo"], "a/pkg");
    assert_eq!(v["docs"], "https://docs.example.org/");
}
