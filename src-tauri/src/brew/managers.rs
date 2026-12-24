use super::{Package, Store, journal, run};
use crate::global::availability;
use serde::Serialize;
use serde_json::Value;

const PROVIDERS: &[(&str, &str)] = &[
    ("cargo", "homebrew/core/rust"),
    ("go", "homebrew/core/go"),
    ("dart", "homebrew/cask/flutter"),
    ("pip", "homebrew/core/python"),
    ("pipx", "homebrew/core/pipx"),
    ("uv", "homebrew/core/uv"),
    ("uvx", "homebrew/core/uv"),
    ("bun", "homebrew/core/bun"),
    ("bunx", "homebrew/core/bun"),
    ("npm", "homebrew/core/node"),
    ("npx", "homebrew/core/node"),
    ("skills", "homebrew/core/node"),
    ("pnpm", "homebrew/core/pnpm"),
    ("mise", "homebrew/core/mise"),
    ("android", "homebrew/cask/android-commandlinetools"),
    ("ollama", "homebrew/core/ollama"),
    ("mas", "homebrew/core/mas"),
];

#[derive(Serialize, Debug, PartialEq)]
pub(crate) struct Offer {
    manager: String,
    package: String,
    version: String,
    command: String,
}

fn offers(json: &str, candidates: &[(&str, &str)], cask: bool) -> Result<Vec<Offer>, String> {
    let data: Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let mut result = Vec::new();
    for row in data[if cask { "casks" } else { "formulae" }]
        .as_array()
        .ok_or("format")?
    {
        if row["disabled"] != false {
            continue;
        }
        let p = Package::parse(row, cask)?;
        if !p.current.is_empty() || p.latest.is_empty() {
            continue;
        }
        for &(manager, provider) in candidates {
            let Some((tap, name)) = provider.rsplit_once('/') else {
                continue;
            };
            if p.tap != tap
                || !(p.id == name
                    || (name == "python"
                        && p.id.starts_with("python@")
                        && row["aliases"]
                            .as_array()
                            .is_some_and(|a| a.iter().any(|v| v == "python"))))
            {
                continue;
            }
            result.push(Offer {
                manager: manager.into(),
                package: p.id.clone(),
                version: p.latest.clone(),
                command: format!("brew install {} {provider}", p.flag()),
            });
        }
    }
    Ok(result)
}

fn query(candidates: &[(&str, &str)], cask: bool) -> Result<Vec<Offer>, String> {
    if candidates.is_empty() {
        return Ok(vec![]);
    }
    let mut args = vec![
        "info",
        "--json=v2",
        if cask { "--cask" } else { "--formula" },
    ];
    for &(_, provider) in candidates {
        if !args.contains(&provider) {
            args.push(provider);
        }
    }
    let data = run(&args, &mut String::new())?;
    offers(&data, candidates, cask)
}

fn available(missing: &[String]) -> Result<Vec<Offer>, String> {
    let mut result = Vec::new();
    let invalid = crate::local_paths::invalid_managers();
    for cask in [false, true] {
        let candidates: Vec<_> = PROVIDERS
            .iter()
            .copied()
            .filter(|(manager, provider)| {
                missing.iter().any(|m| m == manager)
                    && !invalid.iter().any(|m| m == manager)
                    && provider.starts_with("homebrew/cask/") == cask
            })
            .collect();
        result.extend(query(&candidates, cask)?);
    }
    Ok(result)
}

#[tauri::command]
pub(crate) async fn manager_offers(missing: Vec<String>) -> Result<Vec<Offer>, String> {
    tauri::async_runtime::spawn_blocking(move || available(&missing))
        .await
        .map_err(|e| e.to_string())?
}

fn confirmed_plan(offers: &[Offer], confirmed: &str, version: &str) -> Result<Vec<String>, String> {
    let offer = offers
        .iter()
        .find(|o| o.command == confirmed && o.version == version)
        .ok_or("stale")?;
    Ok(offer
        .command
        .split_whitespace()
        .skip(1)
        .map(str::to_owned)
        .collect())
}

#[tauri::command]
pub(crate) async fn install_manager(
    store: tauri::State<'_, Store>,
    manager: String,
    confirmed: String,
    version: String,
) -> Result<(), String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        if journal::active() {
            return Err("busy".into());
        }
        let status = availability::detect();
        if !status.installed.contains(&"brew") || status.installed.contains(&manager.as_str()) {
            return Err("stale".into());
        }
        let args = confirmed_plan(&available(&[manager])?, &confirmed, &version)?;
        cache.clear();
        run(
            &args.iter().map(String::as_str).collect::<Vec<_>>(),
            &mut String::new(),
        )
        .map(|_| ())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_missing_official_enabled_packages_can_be_confirmed() {
        let data = r#"{"formulae":[{"full_name":"node","tap":"homebrew/core","installed":[],"versions":{"stable":"24"},"disabled":false},{"full_name":"pipx","tap":"another/tap","versions":{"stable":"2"},"disabled":false},{"full_name":"mas","tap":"homebrew/core","linked_keg":"1","versions":{"stable":"2"},"disabled":false},{"full_name":"rust","tap":"homebrew/core","versions":{"stable":"1"},"disabled":true}]}"#;
        let list = offers(data, PROVIDERS, false).unwrap();
        assert_eq!(list.len(), 3);
        let cmd = "brew install --formula homebrew/core/node";
        assert_eq!(
            confirmed_plan(&list, cmd, "24").unwrap(),
            ["install", "--formula", "homebrew/core/node"]
        );
        assert!(confirmed_plan(&list, cmd, "23").is_err());
        assert!(confirmed_plan(&list, "brew install other", "24").is_err());
    }
    #[test]
    fn cask_and_python_alias_use_their_own_providers() {
        let cask=offers(r#"{"casks":[{"full_token":"flutter","tap":"homebrew/cask","version":"3","disabled":false}]}"#,PROVIDERS,true).unwrap();
        assert_eq!(cask[0].command, "brew install --cask homebrew/cask/flutter");
        let python=offers(r#"{"formulae":[{"full_name":"python@3.15","aliases":["python"],"tap":"homebrew/core","versions":{"stable":"3.15"},"disabled":false}]}"#,PROVIDERS,false).unwrap();
        assert_eq!(python[0].manager, "pip");
    }
}
