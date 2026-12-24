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
    pub(super) location: Option<String>,
    pub(super) current: String,
    pub(super) latest: String,
    pub(super) outdated: bool,
    #[serde(skip)]
    pub(super) auto_updates: bool,
    pub(super) pinned: bool,
    pub(super) linked: bool,
    pub(super) tap: String,
    pub(super) dependency: bool,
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

impl Package {
    pub(super) fn parse(item: &Value, cask: bool) -> Result<Self, String> {
        let id = item[if cask { "full_token" } else { "full_name" }]
            .as_str()
            .ok_or("format")?;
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
            let path = Path::new("/opt/homebrew/Cellar").join(name).join(version);
            path.is_dir().then(|| path.to_string_lossy().into_owned())
        });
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
            auto_updates: cask && item["auto_updates"] == true,
            pinned: item["pinned"] == true,
            linked: !cask && item["linked_keg"].is_string(),
            dependency: !cask
                && item["installed"]
                    .as_array()
                    .and_then(|list| list.last())
                    .is_some_and(|v| v["installed_on_request"] == false),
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
