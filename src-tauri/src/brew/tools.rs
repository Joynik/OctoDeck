use super::*;
use std::collections::HashSet;
use std::io::Write;

#[derive(Clone, Copy, serde::Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Tool {
    Taps,
    Tap,
    Untap,
    Trust,
    Untrust,
    Services,
    Start,
    Run,
    Stop,
    Restart,
    Doctor,
    Config,
    Update,
    Cleanup,
    Prune,
    Autoremove,
    Export,
    Import,
    Adopt,
}

fn tap_name(id: &str) -> bool {
    valid(id)
        && id.split('/').count() == 2
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_./".contains(&b))
}

fn quoted(s: &str) -> Option<(&str, &str)> {
    let delim = s.chars().next()?;
    if !matches!(delim, '"' | '\'') {
        return None;
    }
    s.strip_prefix(delim)?.split_once(delim)
}

fn github_url(url: &str) -> bool {
    url.strip_prefix("https://github.com/")
        .is_some_and(tap_name)
}

fn directive(line: &str) -> Option<(&str, &str, Option<&str>)> {
    let (kind, arg) = line.split_once(char::is_whitespace)?;
    let (id, rest) = quoted(arg.trim())?;
    let mut tail = rest.trim();
    let mut remote = None;
    if kind == "tap"
        && let Some((url, more)) = tail.strip_prefix(',').and_then(|s| quoted(s.trim()))
    {
        if !github_url(url) {
            return None;
        }
        remote = Some(url);
        tail = more.trim();
    }
    // Read common declarative options as metadata only. Never evaluate a Brewfile.
    if !tail.is_empty() && !tail.starts_with('#') {
        let options = tail.strip_prefix(',')?.trim();
        if ![
            "trusted:",
            "restart_service:",
            "link:",
            "args:",
            "start_service:",
            "conflicts_with:",
            "version:",
            "brew_services:",
        ]
        .iter()
        .any(|key| options.starts_with(key))
            || !options
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_.,:@/+{}[] -\"'".contains(&c))
        {
            return None;
        }
    }
    let good = match kind {
        "tap" => tap_name(id),
        "brew" | "cask" => {
            valid(id) && matches!(id.split('/').count(), 1 | 3) && !id.ends_with(".rb")
        }
        _ => false,
    };
    good.then_some((kind, id, remote))
}
fn import_plan(text: &str, taps: &str, installed: &[Package]) -> Result<Vec<Vec<String>>, String> {
    if text.len() > 1024 * 1024 {
        return Err("Brewfile > 1 MiB".into());
    }
    let mut seen = HashSet::new();
    let mut plan = Vec::new();
    for (i, line) in text.lines().enumerate() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (kind, id, remote) = directive(line).ok_or_else(|| format!("Brewfile · {}", i + 1))?;
        if !seen.insert((kind, id)) {
            continue;
        }
        if kind == "tap" {
            if !taps.lines().any(|t| t == id) {
                let mut args = vec!["tap".into(), id.into()];
                if let Some(url) = remote {
                    args.push(url.into())
                }
                plan.push(args)
            }
        } else {
            let cask = kind == "cask";
            if !installed
                .iter()
                .any(|p| p.id == id && p.cask == cask && !p.current.is_empty())
            {
                plan.push(vec![
                    "install".into(),
                    if cask { "--cask" } else { "--formula" }.into(),
                    id.into(),
                ])
            }
        }
    }
    plan.sort_by_key(|args| args[0] != "tap");
    Ok(plan)
}
fn inventory() -> Result<Vec<Package>, String> {
    parse(&run(
        &["info", "--installed", "--json=v2"],
        &mut String::new(),
    )?)
}
fn services() -> Result<String, String> {
    run(&["services", "list", "--json"], &mut String::new())
}
fn taps() -> Result<String, String> {
    run(&["tap"], &mut String::new())
}
pub(super) fn tap_list() -> Result<Vec<Value>, String> {
    tap_info("--installed")
}
fn tap_info(target: &str) -> Result<Vec<Value>, String> {
    let data = run(&["tap-info", target, "--json"], &mut String::new())?;
    let taps: Vec<Value> = serde_json::from_str(&data).map_err(|e| e.to_string())?;
    Ok(taps
        .into_iter()
        .filter(|v| v["installed"] == true)
        .map(|v| {
            serde_json::json!({
                "name":v["name"],"trusted":v["trusted"],"official":v["official"],
                "formulae":v["formula_names"].as_array().map_or(0,Vec::len),
                "casks":v["cask_tokens"].as_array().map_or(0,Vec::len),
                "formulaNames":v["formula_names"],"caskNames":v["cask_tokens"],"commit":v["HEAD"]
            })
        })
        .collect())
}
fn export_text() -> Result<String, String> {
    Ok(render_brewfile(&taps()?, &inventory()?))
}
fn render_brewfile(names: &str, packages: &[Package]) -> String {
    let mut lines = Vec::new();
    for name in names.lines().filter(|s| tap_name(s)) {
        lines.push(format!("tap \"{name}\""));
    }
    for p in packages {
        if p.dependency || !valid(&p.id) {
            continue;
        }
        let kind = if p.cask { "cask" } else { "brew" };
        lines.push(format!("{kind} \"{}\"", p.id));
    }
    lines.join("\n")
}
fn export() -> Result<String, String> {
    let text = export_text()?;
    let dir = std::path::PathBuf::from(std::env::var_os("HOME").ok_or("HOME")?).join("Downloads");
    for index in 0..1000 {
        let path = dir.join(if index == 0 {
            "Brewfile".into()
        } else {
            format!("Brewfile-{index}")
        });
        match std::fs::File::create_new(&path) {
            Ok(mut file) => {
                writeln!(file, "{text}").map_err(|e| e.to_string())?;
                return Ok(path.display().to_string());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Downloads".into())
}

pub(super) fn checked(plan: &str, confirmed: Option<&str>) -> Result<bool, String> {
    match confirmed {
        None => Ok(false),
        Some(expected) if expected == plan => Ok(true),
        _ => Err("stale".into()),
    }
}
pub(super) fn call(args: &[&str]) -> Result<String, String> {
    let mut warnings = String::new();
    let output = run(args, &mut warnings)?;
    Ok(format!("{output}{warnings}").trim().to_string())
}
fn perform(
    tool: Tool,
    input: &str,
    confirmed: Option<&str>,
    cache: &mut Vec<Package>,
) -> Result<String, String> {
    use Tool::*;
    match tool {
        Taps => serde_json::to_string(&tap_list()?).map_err(|e| e.to_string()),
        Trust | Untrust => {
            if !tap_name(input) {
                return Err("owner/repo".into());
            }
            let mut repo = tap_info(input)?
                .into_iter()
                .find(|v| v["name"] == input)
                .ok_or("stale")?;
            if repo["official"] == true || repo["trusted"] != (tool == Untrust) {
                return Err("stale".into());
            }
            let verb = if tool == Trust { "trust" } else { "untrust" };
            let plan = format!(
                "brew {verb} --tap {input}\n{}",
                repo["commit"].as_str().unwrap_or_default()
            );
            if !checked(&plan, confirmed)? {
                return Ok(plan);
            }
            let message = call(&[verb, "--tap", input])?;
            repo["trusted"] = Value::Bool(tool == Trust);
            let added = replace_tap(cache, &repo);
            Ok(serde_json::json!({"tap":repo,"added":added,"message":message}).to_string())
        }
        Services => super::service::list(),
        Config => call(&["config"]),
        Doctor => call(&["doctor"]),
        Update => call(&["update"]),
        Export => export(),
        Import => {
            let steps = import_plan(input, &taps()?, &inventory()?)?;
            let description = steps
                .iter()
                .map(|args| format!("brew {}", args.join(" ")))
                .collect::<Vec<_>>()
                .join("\n");
            if !checked(&description, confirmed)? {
                return Ok(description);
            }
            let mut results = Vec::new();
            let _progress = journal::Batch::begin(steps.len());
            for args in steps {
                journal::advance();
                let command = args.iter().map(String::as_str).collect::<Vec<_>>();
                call(&command)
                    .map_err(|e| format!("{}\nbrew {}\n{e}", results.join("\n"), args.join(" ")))?;
                results.push(format!("✓ brew {}", args.join(" ")));
            }
            Ok(results.join("\n"))
        }
        Cleanup | Prune | Autoremove => {
            let mut args = match tool {
                Prune => vec!["cleanup", "--prune=all"],
                Autoremove => vec!["autoremove"],
                _ => vec!["cleanup"],
            };
            args.push("--dry-run");
            let plan = call(&args)?;
            if plan.is_empty() || !checked(&plan, confirmed)? {
                return Ok(plan);
            }
            args.pop();
            call(&args)
        }
        Tap | Untap => {
            if !tap_name(input) {
                return Err("owner/repo".into());
            }
            if tool == Untap {
                if !taps()?.lines().any(|line| line == input) {
                    return Err("stale".into());
                }
                let plan = format!("brew untap {input}");
                if !checked(&plan, confirmed)? {
                    return Ok(plan);
                }
                call(&["untap", input])
            } else {
                call(&["tap", input])
            }
        }
        Start | Run | Stop | Restart => {
            let list: Vec<Value> = serde_json::from_str(&services()?).map_err(|e| e.to_string())?;
            if !valid(input) || !list.iter().any(|s| s["name"] == input) {
                return Err("stale".into());
            }
            let verb = match tool {
                Start => "start",
                Run => "run",
                Stop => "stop",
                _ => "restart",
            };
            call(&["services", verb, input])
        }
        Adopt => super::catalog::adopt(input, confirmed),
    }
}
#[tauri::command]
pub(crate) async fn tool(
    store: tauri::State<'_, Store>,
    tool: Tool,
    trace: Option<String>,
    input: String,
    confirmed: Option<String>,
) -> Result<String, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if confirmed.is_some() {
            match tool {
                Tool::Import => crate::auth::check("batch")?,
                Tool::Cleanup | Tool::Prune | Tool::Autoremove => crate::auth::check("cleanup")?,
                Tool::Untap => crate::auth::check("removal")?,
                _ => {}
            }
        }
        if tool == Tool::Adopt && confirmed.is_none() {
            return super::catalog::adopt(&input, None);
        }
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        let _recording = trace
            .filter(|_| {
                matches!(
                    tool,
                    Tool::Export
                        | Tool::Import
                        | Tool::Doctor
                        | Tool::Config
                        | Tool::Update
                        | Tool::Cleanup
                        | Tool::Prune
                        | Tool::Autoremove
                )
            })
            .map(journal::Recording::start);
        perform(tool, &input, confirmed.as_deref(), &mut cache)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn brewfile_fixture_round_trip_preserves_explicit_packages() {
        let mut dep = catalog_package("dep", false);
        dep.dependency = true;
        let packages = [
            catalog_package("foo/bar/app", true),
            catalog_package("git", false),
            dep,
        ];
        let text = render_brewfile("foo/bar", &packages);
        assert_eq!(text, "tap \"foo/bar\"\ncask \"foo/bar/app\"\nbrew \"git\"");
        let plan = import_plan(&text, "foo/bar", &[]).unwrap();
        assert_eq!(plan[0], ["install", "--cask", "foo/bar/app"]);
        assert_eq!(plan[1], ["install", "--formula", "git"]);
    }
    #[test]
    fn brewfile_allows_data_only() {
        for line in [
            "system 'oops'",
            "brew \"#{x}\"",
            "tap \"bad\"",
            "cask \"--force\"",
            "brew \"a.rb\"",
            "tap \"user/repo\"; exit",
            "brew \"foo\", postinstall: \"run\"",
            "tap \"a/b\", \"https://example.org/alt.git\"",
        ] {
            assert!(directive(line).is_none(), "{line}")
        }
        let plan = import_plan(
            "# ignored\nbrew 'git'\ntap \"foo/bar\"\ncask \"widget\"\nbrew 'git'\ntap 'skip/tap'",
            "skip/tap",
            &[],
        )
        .unwrap();
        assert_eq!(plan.len(), 3);
        let dump = r#"tap "abc/xyz", "https://github.com/abc/tool.git", trusted: true
brew "db", restart_service: :changed, link: true
cask "app", trusted: true"#;
        let imported = import_plan(dump, "", &[]).unwrap();
        assert_eq!(
            imported[0],
            ["tap", "abc/xyz", "https://github.com/abc/tool.git"]
        );
        assert_eq!(imported[1], ["install", "--formula", "db"]);
        assert_eq!(imported[2], ["install", "--cask", "app"]);
        assert_eq!(plan[0], ["tap", "foo/bar"]);
        assert_eq!(plan[2], ["install", "--cask", "widget"]);
    }
    #[test]
    fn changed_plans_cannot_execute() {
        assert_eq!(checked("one", None), Ok(false));
        assert!(checked("two", Some("one")).is_err());
        assert_eq!(checked("two", Some("two")), Ok(true));
    }

    #[test]
    #[ignore = "requires local Homebrew"]
    fn inspect_real_tools_without_applying() {
        let exported = export_text().unwrap();
        if let Some(path) = std::env::var_os("TOOLATLAS_TEST_BREWFILE") {
            let sample = std::fs::read_to_string(path).unwrap();
            let plan = import_plan(&sample, "", &[]).unwrap();
            println!("Homebrew Brewfile: {} directives", plan.len());
            assert!(!plan.is_empty());
        }
        let repos = taps().unwrap();
        assert_eq!(tap_list().unwrap().len(), repos.lines().count());
        let items = inventory().unwrap();
        assert!(import_plan(&exported, &repos, &items).unwrap().is_empty());
        let services: Vec<Value> = serde_json::from_str(&services().unwrap()).unwrap();
        println!(
            "{} taps, {} services, {} exported lines",
            repos.lines().count(),
            services.len(),
            exported.lines().count()
        );
        for mode in [Tool::Cleanup, Tool::Prune, Tool::Autoremove] {
            let preview = perform(mode, "", None, &mut Vec::new()).unwrap();
            println!("{mode:?} preview lines: {}", preview.lines().count());
        }
    }
}
