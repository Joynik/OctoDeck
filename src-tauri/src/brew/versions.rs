mod mapping;
use super::*;
use std::{collections::BTreeSet, fs, io::Write, path::PathBuf};

fn token(id: &str) -> &str {
    id.rsplit('/').next().unwrap_or(id)
}
fn base(name: &str) -> &str {
    name.rsplit_once('@')
        .filter(|(_, s)| numeric(s))
        .map_or(name, |(b, _)| b)
}
fn numeric(s: &str) -> bool {
    s.len() <= 64
        && s.split('.')
            .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
}
fn official(cask: bool) -> &'static str {
    if cask {
        "homebrew/cask"
    } else {
        "homebrew/core"
    }
}
fn qualified(p: &Package) -> String {
    format!("{}/{}", p.tap, token(&p.id))
}
fn personal_version(p: &Package) -> bool {
    !p.cask && p.tap.ends_with("/versions") && base(token(&p.id)) != token(&p.id)
}
fn target_allowed(p: &Package, id: &str, source: bool) -> bool {
    if !valid(id) || id.ends_with(".rb") || id.split('/').count() != 3 || id == qualified(p) {
        return false;
    }
    let Some((tap, name)) = id.rsplit_once('/') else {
        return false;
    };
    if source {
        return !p.current.is_empty() && name == token(&p.id) && tap != p.tap;
    }
    (tap == p.tap && base(name) == base(token(&p.id)))
        || (personal_version(p) && tap == "homebrew/core" && name == base(token(&p.id)))
}
fn targets(p: &Package, source: bool) -> Result<Vec<String>, String> {
    let mut names = BTreeSet::new();
    if source || p.tap == official(p.cask) || personal_version(p) {
        let data = run(
            &[if p.cask { "casks" } else { "formulae" }],
            &mut String::new(),
        )?;
        for id in data.split_whitespace().filter(|s| !s.contains('/')) {
            let full = format!("{}/{}", official(p.cask), id);
            if target_allowed(p, &full, source) || (source && mapping::allowed(p, &full)) {
                names.insert(full);
            }
        }
    }
    if source || p.tap != official(p.cask) {
        for full in tap_packages(&tools::tap_list()?, p.cask) {
            if target_allowed(p, &full, source) || (source && mapping::allowed(p, &full)) {
                names.insert(full);
            }
        }
    }
    Ok(names.into_iter().collect())
}

fn github_path(p: &Package) -> Result<String, String> {
    let name = token(&p.id);
    if !valid(name)
        || name.contains('@')
        || !name.starts_with(|c: char| c.is_ascii_alphanumeric())
        || !(p.tap == official(p.cask)
            || p.cask
                && (p.tap.starts_with("octodeck/archive-")
                    || p.tap.starts_with("toolatlas/archive-")))
    {
        return Err("noHistory".into());
    }
    let (repo, folder) = if p.cask {
        ("homebrew-cask", "Casks")
    } else {
        ("homebrew-core", "Formula")
    };
    Ok(format!("{repo}/{folder}/{}/{name}.rb", &name[..1]))
}

#[derive(Serialize)]
pub(crate) struct Revision {
    version: String,
    sha: String,
}
fn revisions(data: &Value, name: &str, cask: bool) -> Vec<Revision> {
    let mut seen = BTreeSet::new();
    data.as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| {
            let sha = row["sha"].as_str()?;
            if sha.len() != 40
                || !sha.bytes().all(|b| b.is_ascii_hexdigit())
                || cask && row["commit"]["verification"]["verified"] != true
            {
                return None;
            }
            let title = row["commit"]["message"].as_str()?.lines().next()?;
            let label = title
                .strip_prefix(name)?
                .strip_prefix(' ')?
                .split_whitespace()
                .next()?;
            let version = label.split(',').next()?;
            if !numeric(version) || !seen.insert(version) {
                return None;
            }
            Some(Revision {
                version: version.into(),
                sha: sha.into(),
            })
        })
        .collect()
}
fn history(p: &Package) -> Result<Vec<Revision>, String> {
    let path = github_path(p)?;
    let (repo, file) = path.split_once('/').ok_or("format")?;
    let json = catalog::fetch(&format!(
        "https://api.github.com/repos/Homebrew/{repo}/commits?path={file}&per_page=40"
    ))?;
    Ok(revisions(&json, token(&p.id), p.cask))
}

#[tauri::command]
pub(crate) async fn version_options(
    store: tauri::State<'_, Store>,
    id: String,
    cask: bool,
    source: bool,
) -> Result<Vec<String>, String> {
    let p = lookup(&store.0.try_lock().map_err(|_| "busy")?[..], &id, cask)?;
    tauri::async_runtime::spawn_blocking(move || targets(&p, source))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub(crate) async fn version_history(
    store: tauri::State<'_, Store>,
    id: String,
    cask: bool,
) -> Result<Vec<Revision>, String> {
    let p = lookup(&store.0.try_lock().map_err(|_| "busy")?[..], &id, cask)?;
    tauri::async_runtime::spawn_blocking(move || history(&p))
        .await
        .map_err(|e| e.to_string())?
}

struct Archive {
    tap: String,
    file: PathBuf,
    body: String,
    sha: String,
}
impl Archive {
    fn fetch(p: &Package, sha: &str) -> Result<Self, String> {
        if !p.cask {
            return Err("stale".into());
        }
        let revision = history(p)?
            .into_iter()
            .find(|v| v.sha == sha)
            .ok_or("stale")?;
        let path = github_path(p)?;
        let (repo, file) = path.split_once('/').ok_or("format")?;
        let url = format!("https://raw.githubusercontent.com/Homebrew/{repo}/{sha}/{file}");
        let out = Command::new("/usr/bin/curl")
            .args([
                "-q",
                "-fsS",
                "--max-time",
                "15",
                "--max-filesize",
                "524288",
                &url,
            ])
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            return Err("offline".into());
        }
        let body = String::from_utf8(out.stdout).map_err(|_| "format")?;
        let name = token(&p.id);
        if !body
            .lines()
            .any(|l| l.trim() == format!("cask \"{name}\" do"))
            || !body.lines().any(|l| {
                l.trim()
                    .strip_prefix("version \"")
                    .and_then(|t| t.split([',', '"']).next())
                    == Some(&revision.version)
            })
        {
            return Err("noHistory".into());
        }
        let tap = format!("octodeck/archive-{}", &sha[..16]);
        let prefix = crate::local_paths::brew_prefix();
        let repo = if prefix == Path::new("/usr/local") {
            prefix.join("Homebrew")
        } else {
            prefix
        };
        let file = repo.join(format!(
            "Library/Taps/octodeck/homebrew-archive-{}/Casks/{name}.rb",
            &sha[..16]
        ));
        Ok(Self {
            tap,
            file,
            body,
            sha: sha.into(),
        })
    }

    fn prepare(&self) -> Result<(), String> {
        let dir = self.file.parent().ok_or("format")?;
        let root = dir.parent().ok_or("format")?;
        if self.file.ancestors().any(Path::is_symlink) {
            return Err("stale".into());
        }
        if !root.exists() {
            tools::call(&["tap-new", "--no-git", &self.tap])?;
            if self.file.ancestors().any(Path::is_symlink) {
                return Err("stale".into());
            }
        }
        if !self.file.try_exists().map_err(|e| e.to_string())? {
            if !root.is_dir() {
                return Err("stale".into());
            }
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            if self.file.ancestors().any(Path::is_symlink) {
                return Err("stale".into());
            }
            let temp = dir.join(format!(
                ".octodeck-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map_err(|e| e.to_string())?
                    .as_nanos()
            ));
            let mut file = fs::File::create_new(&temp).map_err(|e| e.to_string())?;
            // Publish only complete data. hard_link cannot overwrite a concurrent file.
            let result = file
                .write_all(self.body.as_bytes())
                .and_then(|()| file.sync_all())
                .and_then(|()| fs::hard_link(&temp, &self.file));
            let cleanup = fs::remove_file(&temp);
            result.and(cleanup).map_err(|e| e.to_string())?;
        }
        if fs::read_to_string(&self.file).map_err(|e| e.to_string())? != self.body {
            return Err("stale".into());
        }
        Ok(())
    }
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Choice {
    id: String,
    cask: bool,
    kind: String,
    target: String,
}
fn metadata(id: &str, cask: bool) -> Result<Package, String> {
    let json = run(
        &[
            "info",
            "--json=v2",
            if cask { "--cask" } else { "--formula" },
            id,
        ],
        &mut String::new(),
    )?;
    parse(&json)?
        .into_iter()
        .find(|p| p.cask == cask && qualified(p) == id)
        .ok_or_else(|| "stale".into())
}

fn plan_text(p: &Package, steps: &[Vec<String>], notes: &str) -> String {
    let commands = steps
        .iter()
        .map(|s| format!("brew {}", s.join(" ")))
        .collect::<Vec<_>>()
        .join("\n");
    format!("{} · {}\n{notes}\n{commands}", qualified(p), p.current)
}
fn execute_steps(
    steps: &[Vec<String>],
    restore: Option<&str>,
    mut call: impl FnMut(&[&str]) -> Result<String, String>,
) -> Result<(), String> {
    let mut unlinked = false;
    for step in steps {
        let args = step.iter().map(String::as_str).collect::<Vec<_>>();
        if let Err(err) = call(&args) {
            if unlinked
                && let Some(name) = restore
                && let Err(rollback) = call(&["link", "--formula", name])
            {
                return Err(format!("{err}\nbrew link --formula {name}\n{rollback}"));
            }
            return Err(err);
        }
        unlinked |= args.first() == Some(&"unlink");
    }
    Ok(())
}

fn prepare(
    p: &Package,
    choice: &Choice,
    confirmed: Option<&str>,
) -> Result<Option<String>, String> {
    if p.pinned || !valid(&p.id) || p.id.ends_with(".rb") {
        return Err("stale".into());
    }
    let actual = inspect(p)?;
    if actual.tap != p.tap
        || actual.current != p.current
        || actual.pinned
        || (!p.latest.is_empty() && p.latest != actual.latest)
    {
        return Err("stale".into());
    }
    let p = &actual;
    let current = qualified(p);
    let target = &choice.target;
    let installed = !p.current.is_empty();
    let mut steps: Vec<Vec<String>> = vec![];
    let mut archive = None;
    let mut notes = String::new();
    let mut verify = None;
    let mut activate = None;
    match choice.kind.as_str() {
        "mapping" => return mapping::prepare(p, target, confirmed),
        "source" | "variant" => {
            let source = choice.kind == "source";
            if !target_allowed(p, target, source) || !targets(p, source)?.contains(target) {
                return Err("stale".into());
            }
            let dest = metadata(target, p.cask)?;
            if dest.pinned || dest.latest.is_empty() {
                return Err("stale".into());
            }
            notes = format!(
                "{}\n{} · {}\n{}",
                p.homepage, target, dest.latest, dest.homepage
            );
            if source {
                if dest.latest == p.current {
                    return Err("sameVersion".into());
                }
                steps.push(vec!["upgrade".into(), p.flag().into(), target.clone()]);
                verify = Some(target.clone());
            } else {
                if dest.current.is_empty() {
                    steps.push(vec!["install".into(), p.flag().into(), target.clone()]);
                } else if p.cask {
                    return Err("sameVersion".into());
                }
                if !p.cask {
                    activate = Some(target.clone());
                }
            }
        }
        "formula" if !p.cask && numeric(target) && base(token(&p.id)) == token(&p.id) => {
            if target == &p.current || target == &p.latest {
                return Err("sameVersion".into());
            }
            let name = token(&p.id);
            steps.push(vec![
                "version-install".into(),
                current.clone(),
                target.clone(),
            ]);
            activate = Some(format!("{name}@{target}"));
        }
        "archive" if p.cask => {
            let snapshot = Archive::fetch(p, target)?;
            let name = format!("{}/{}", snapshot.tap, token(&p.id));
            notes = format!(
                "Homebrew/homebrew-cask · {}\n{}\n{}",
                snapshot.sha,
                snapshot.file.display(),
                snapshot
                    .body
                    .lines()
                    .filter(|l| l.trim().starts_with("version "))
                    .collect::<Vec<_>>()
                    .join("\n")
            );
            if !snapshot
                .file
                .parent()
                .and_then(Path::parent)
                .is_some_and(Path::exists)
            {
                steps.push(vec![
                    "tap-new".into(),
                    "--no-git".into(),
                    snapshot.tap.clone(),
                ]);
            }
            steps.push(vec![
                if installed { "reinstall" } else { "install" }.into(),
                "--cask".into(),
                "--require-sha".into(),
                "--no-ask".into(),
                name.clone(),
            ]);
            verify = Some(name);
            archive = Some(snapshot);
        }
        "latest" => {
            let id = if p.cask
                && (p.tap.starts_with("octodeck/archive-")
                    || p.tap.starts_with("toolatlas/archive-"))
            {
                format!("homebrew/cask/{}", token(&p.id))
            } else {
                current.clone()
            };
            let dest = metadata(&id, p.cask)?;
            let verb = if !installed {
                "install"
            } else if id != current {
                "reinstall"
            } else if p.outdated {
                "upgrade"
            } else {
                return Err("sameVersion".into());
            };
            notes = format!("{} · {}", id, dest.latest);
            steps.push(vec![verb.into(), p.flag().into(), id.clone()]);
            if id != current {
                verify = Some(id);
            }
        }
        _ => return Err("stale".into()),
    }
    let linked = crate::local_paths::brew_prefix()
        .join("var/homebrew/linked")
        .join(token(&p.id))
        .is_symlink();
    let mut restore = None;
    if let Some(name) = activate {
        if installed && linked {
            steps.insert(
                0,
                vec!["unlink".into(), "--formula".into(), current.clone()],
            );
            restore = Some(current.as_str());
        }
        steps.push(vec!["link".into(), "--formula".into(), name]);
    }
    let plan = plan_text(p, &steps, &notes);
    if !tools::checked(&plan, confirmed)? {
        return Ok(Some(plan));
    }
    if let Some(snapshot) = archive {
        snapshot.prepare()?;
        steps.retain(|s| s[0] != "tap-new");
    }
    execute_steps(&steps, restore, |args| {
        let output = tools::call(args)?;
        if let ["link", "--formula", name] = args
            && !crate::local_paths::brew_prefix()
                .join("var/homebrew/linked")
                .join(token(name))
                .is_symlink()
        {
            return Err("linkFailed".into());
        }
        Ok(output)
    })?;
    if let Some(target) = verify {
        let list = parse(&run(
            &["info", "--installed", "--json=v2"],
            &mut String::new(),
        )?)?;
        if !list
            .iter()
            .any(|q| q.cask == p.cask && !q.current.is_empty() && qualified(q) == target)
        {
            return Err("sourceUnchanged".into());
        }
    }
    Ok(None)
}

#[tauri::command]
pub(crate) async fn apply_version(
    store: tauri::State<'_, Store>,
    choice: Choice,
    confirmed: Option<String>,
) -> Result<Option<String>, String> {
    let store = store.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut cache = store.0.try_lock().map_err(|_| "busy")?;
        let p = lookup(&cache, &choice.id, choice.cask)?;
        let result = prepare(&p, &choice, confirmed.as_deref());
        if confirmed.is_some() {
            cache.clear();
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn same_name_only_within_kind_and_different_tap() {
        let mut p = catalog_package("a/b/demo", false);
        assert!(!target_allowed(&p, "homebrew/core/demo", true));
        p.current = "2".into();
        assert!(target_allowed(&p, "homebrew/core/demo", true));
        for id in [
            "a/b/demo",
            "a/b/demo@1",
            "other/tap/another",
            "x/y/../demo",
            "--help",
        ] {
            assert!(!target_allowed(&p, id, true));
        }
        assert!(target_allowed(&p, "a/b/demo@3.10", false));
        assert!(!target_allowed(&p, "a/b/demo@nightly", false));
        assert!(!target_allowed(&p, "x/y/demo@1", false));
        let alt = catalog_package("local/versions/demo@1.0", false);
        assert!(target_allowed(&alt, "homebrew/core/demo", false));
        assert!(!target_allowed(&alt, "homebrew/core/other", false));
    }
    #[test]
    fn only_verified_named_cask_versions_from_official_history() {
        let entry = |msg: &str, verified: bool| serde_json::json!({"sha":"a".repeat(40),"commit":{"message":msg,"verification":{"verified":verified}}});
        let data = Value::Array(vec![
            entry("demo 3.2,build", true),
            entry("demo 3.2", true),
            entry("demo 1.0", false),
            entry("else 2.3", true),
            entry("demo: clean up", true),
        ]);
        let found = revisions(&data, "demo", true);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].version, "3.2");
        assert!(github_path(&catalog_package("a/b/demo", true)).is_err());
        assert_eq!(
            github_path(&catalog_package("android-studio", true)).unwrap(),
            "homebrew-cask/Casks/a/android-studio.rb"
        );
    }
    #[test]
    fn roll_back_links_on_install_failure() {
        let steps = vec![
            vec!["unlink".into(), "--formula".into(), "foo".into()],
            vec!["version-install".into(), "foo".into(), "1".into()],
        ];
        let mut calls = vec![];
        let result = execute_steps(&steps, Some("foo"), |args| {
            calls.push(args.join(" "));
            if args[0] == "version-install" {
                return Err("unavailable".into());
            }
            Ok(String::new())
        });
        assert!(result.is_err());
        assert_eq!(
            calls,
            [
                "unlink --formula foo",
                "version-install foo 1",
                "link --formula foo"
            ]
        );
    }
    #[test]
    fn pinned_package_and_invalid_input_never_reach_homebrew() {
        let mut p = catalog_package("demo", false);
        p.pinned = true;
        let choice = Choice {
            id: p.id.clone(),
            cask: false,
            kind: "formula".into(),
            target: "1.0".into(),
        };
        assert!(prepare(&p, &choice, None).is_err());
        for s in [
            "",
            "12..1",
            "--help",
            "0.2/1",
            "0.3; true",
            "1.2@2",
            "latest",
        ] {
            assert!(!numeric(s));
        }
    }
}

#[test]
fn archive_retries_missing_files_and_preserves_existing_content() {
    let root = std::env::temp_dir().canonicalize().unwrap().join(format!(
        "octodeck-retry-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let dir = root.join("Casks");
    fs::create_dir_all(&dir).unwrap();
    let archive = Archive {
        file: dir.join("demo.rb"),
        body: "example".into(),
        tap: "octodeck/archive-demo".into(),
        sha: "fixture".into(),
    };
    let result = archive.prepare();
    let body = fs::read_to_string(&archive.file);
    fs::write(&archive.file, "other").unwrap();
    let conflict = archive.prepare();
    let preserved = fs::read_to_string(&archive.file).unwrap();
    fs::remove_dir_all(root).unwrap();
    assert!(result.is_ok(), "{result:?}");
    assert_eq!(body.unwrap(), "example");
    assert!(conflict.is_err());
    assert_eq!(preserved, "other");
}
