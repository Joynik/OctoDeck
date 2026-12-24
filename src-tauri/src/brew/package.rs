use super::*;
#[derive(Clone, Debug, Serialize)]
pub(crate) struct Package {
    pub(super) id: String,
    pub(super) name: String,
    pub(super) cask: bool,
    pub(super) description: String,
    pub(super) homepage: String,
    pub(super) host: Option<String>,
    pub(super) repository: Option<String>,
    pub(super) binary: Option<String>,
    pub(super) service: Option<bool>,
    pub(super) download_size: Option<u64>,
    pub(super) installed_size: Option<u64>,
    pub(super) location: Option<String>,
    pub(super) current: String,
    pub(super) latest: String,
    pub(super) outdated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) app_version: Option<Box<app_version::AppVersion>>,
    pub(super) possible_update: bool,
    pub(super) auto_updates: bool,
    pub(super) pinned: bool,
    pub(super) linked: bool,
    pub(super) tap: String,
    pub(super) dependency: bool,
    pub(super) requested: Option<bool>,
    pub(super) lifecycle: Option<&'static str>,
    pub(super) reason: Option<String>,
    pub(super) path: Option<String>,
    #[serde(skip)]
    pub(super) cleanup: Vec<Value>,
    pub(super) dependencies: Vec<(String, bool)>,
}

pub(crate) fn github_repository(url: &tauri::Url) -> Option<String> {
    if !matches!(
        url.host_str(),
        Some("github.com" | "www.github.com" | "codeload.github.com" | "api.github.com")
    ) {
        return None;
    }
    let mut parts = url.path_segments()?;
    if url.host_str() == Some("api.github.com") && parts.next()? != "repos" {
        return None;
    }
    let owner = parts.next()?;
    let name = parts.next()?.trim_end_matches(".git");
    let repo = format!("{owner}/{name}");
    valid(&repo).then_some(repo)
}

pub(super) fn lifecycle(item: &Value) -> (Option<&'static str>, Option<String>) {
    let (state, prefix) = if item["disabled"] == true {
        ("disabled", "disable")
    } else if item["deprecated"] == true {
        ("deprecated", "deprecation")
    } else {
        return (None, None);
    };
    let details = ["date", "reason", "replacement_formula", "replacement_cask"]
        .into_iter()
        .filter_map(|suffix| item[format!("{prefix}_{suffix}")].as_str())
        .collect::<Vec<_>>()
        .join(" · ");
    (Some(state), (!details.is_empty()).then_some(details))
}
pub(super) fn versions(item: &Value, cask: bool) -> (Option<&str>, String) {
    let current = if cask {
        item["installed"].as_str()
    } else {
        item["linked_keg"]
            .as_str()
            .or_else(|| item["installed"].as_array()?.last()?["version"].as_str())
    };
    let latest = if cask {
        item["version"].as_str()
    } else {
        item["versions"]["stable"].as_str()
    };
    let revision = item["revision"].as_u64().unwrap_or_default();
    let mut latest = latest.unwrap_or_default().to_owned();
    if revision > 0 && !latest.is_empty() {
        latest.push_str(&format!("_{revision}"))
    }
    (current, latest)
}
impl Package {
    pub(super) fn parse(item: &Value, cask: bool) -> Result<Self, String> {
        let id = item[if cask { "full_token" } else { "full_name" }]
            .as_str()
            .ok_or("format")?;
        let (current, latest) = versions(item, cask);
        let mut dependencies = Vec::new();
        let mut add = |values: &Value, kind: bool| {
            if let Some(list) = values.as_array() {
                for id in list.iter().filter_map(Value::as_str) {
                    dependencies.push((id.to_owned(), kind));
                }
            }
        };
        if cask {
            add(&item["depends_on"]["formula"], false);
            add(&item["depends_on"]["cask"], true);
        } else {
            add(&item["dependencies"], false);
        }
        let homepage = item["homepage"].as_str().unwrap_or_default();
        let url = if cask {
            &item["url"]
        } else {
            &item["urls"]["stable"]["url"]
        };
        let download = url.as_str().and_then(|s| tauri::Url::parse(s).ok());
        let host = download
            .as_ref()
            .and_then(tauri::Url::host_str)
            .map(String::from);
        let repository = download
            .as_ref()
            .and_then(github_repository)
            .or_else(|| github_repository(&tauri::Url::parse(homepage).ok()?));
        let location = current.and_then(|version| {
            if cask {
                return catalog::app_path(item);
            }
            let name = id.rsplit('/').next()?;
            if !valid(name)
                || version.is_empty()
                || version.starts_with('.')
                || version.contains('/')
            {
                return None;
            }
            let path = crate::local_paths::brew_prefix()
                .join("Cellar")
                .join(name)
                .join(version);
            path.is_dir().then(|| path.to_string_lossy().into_owned())
        });
        let receipt = if cask {
            item
        } else {
            item["installed"]
                .as_array()
                .and_then(|list| {
                    list.iter()
                        .find(|r| r["version"].as_str() == current)
                        .or_else(|| list.last())
                })
                .unwrap_or(&Value::Null)
        };
        let requested = receipt["installed_on_request"].as_bool();
        let (lifecycle, reason) = lifecycle(item);
        Ok(Self {
            cleanup: item["artifacts"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|a| a.get("zap"))
                .filter(|a| !a.is_null())
                .cloned()
                .collect(),
            host,
            repository,
            binary: location.as_ref().filter(|_| !cask).and_then(|root| {
                let bin = Path::new(root).join("bin");
                bin.is_dir().then(|| bin.to_string_lossy().into_owned())
            }),
            service: item.get("service").map(Value::is_object),
            download_size: item["download_size"].as_u64(),
            installed_size: item["installed_size"].as_u64(),
            app_version: if cask && current.is_some() && item["auto_updates"] == true {
                app_version::detect(item, location.as_deref())
            } else {
                None
            },
            location,
            dependencies,
            id: id.into(),
            name: if cask {
                item["name"][0].as_str()
            } else {
                item["name"].as_str()
            }
            .unwrap_or(id)
            .into(),
            cask,
            homepage: homepage.into(),
            description: item["desc"].as_str().unwrap_or_default().into(),
            current: current.unwrap_or_default().into(),
            latest,
            outdated: item["outdated"] == true,
            possible_update: false,
            auto_updates: cask && item["auto_updates"] == true,
            pinned: item["pinned"] == true,
            linked: !cask && item["linked_keg"].is_string(),
            dependency: requested == Some(false)
                || (requested.is_none() && receipt["installed_as_dependency"] == true),
            requested,
            lifecycle,
            reason,
            tap: item["tap"].as_str().unwrap_or_default().into(),
            path: catalog::app_path(item),
        })
    }
    pub(super) fn flag(&self) -> &'static str {
        if self.cask { "--cask" } else { "--formula" }
    }
    pub(super) fn action(&self) -> Option<&'static str> {
        if self.current.is_empty() {
            Some("install")
        } else if self.outdated && !self.pinned {
            Some("upgrade")
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn preview_keeps_unknown_sizes_and_exposes_declared_services() {
        let p = Package::parse(
            &serde_json::json!({"full_name":"a","service":{"run":["bin/a"]},"installed_size":42}),
            false,
        )
        .unwrap();
        assert_eq!(p.service, Some(true));
        assert_eq!(p.installed_size, Some(42));
        assert_eq!(p.download_size, None);
        assert!(p.binary.is_none());
    }
    use super::*;
    #[test]
    fn linked_receipt_drives_origin_and_disabled_takes_priority() {
        let p=Package::parse(&serde_json::json!({"full_name":"tool","linked_keg":"2","installed":[{"version":"2","installed_on_request":true},{"version":"1","installed_on_request":false}],"deprecated":true,"disabled":true,"disable_reason":"unsupported"}),false).unwrap();
        assert_eq!(p.requested, Some(true));
        assert!(!p.dependency);
        assert_eq!(p.lifecycle, Some("disabled"));
        assert_eq!(p.reason.as_deref(), Some("unsupported"));
        let cask = Package::parse(
            &serde_json::json!({"full_token":"app","deprecated":true}),
            true,
        )
        .unwrap();
        assert_eq!(cask.requested, None);
        assert_eq!(cask.lifecycle, Some("deprecated"));
    }
}
