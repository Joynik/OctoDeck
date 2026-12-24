// A differently named Formula is a separate installation, never a receipt edit.
use super::*;
use std::os::unix::fs::PermissionsExt;

pub(super) fn allowed(p: &Package, id: &str) -> bool {
    !p.cask
        && !p.current.is_empty()
        && !p.pinned
        && !p.dependency
        && valid(id)
        && id.split('/').count() == 3
        && !id.ends_with(".rb")
        && token(&p.id) != token(id)
        && id.rsplit_once('/').is_some_and(|(tap, _)| tap != p.tap)
}

fn root(p: &Package) -> Result<PathBuf, String> {
    let path = PathBuf::from(p.location.as_deref().ok_or("stale")?);
    let receipt: Value =
        serde_json::from_slice(&fs::read(path.join("INSTALL_RECEIPT.json")).map_err(|_| "stale")?)
            .map_err(|_| "stale")?;
    if receipt["source"]["tap"] != p.tap || path.canonicalize().ok().as_ref() != Some(&path) {
        return Err("stale".into());
    }
    Ok(path)
}

fn active_commands(prefix: &Path, root: &Path) -> Result<Vec<PathBuf>, String> {
    let mut commands = Vec::new();
    for dir in ["bin", "sbin"] {
        let folder = root.join(dir);
        if !folder.is_dir() {
            continue;
        }
        for entry in fs::read_dir(folder).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = Path::new(dir).join(entry.file_name());
            let link = prefix.join(&path);
            if link.is_symlink()
                && let Ok(dest) = link.canonicalize()
                && dest.starts_with(root)
                && entry.path().canonicalize().ok().as_ref() == Some(&dest)
            {
                commands.push(path);
            }
        }
    }
    if commands.is_empty() {
        return Err("noCommands".into());
    }
    commands.sort();
    Ok(commands)
}

fn check_commands(root: &Path, commands: &[PathBuf]) -> Result<(), String> {
    for path in commands {
        let file = root.join(path);
        if !file.canonicalize().is_ok_and(|p| p.starts_with(root))
            || !file
                .metadata()
                .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
        {
            return Err("missingCommands".into());
        }
    }
    Ok(())
}

fn steps(from: &str, to: &str, install: bool) -> Vec<Vec<String>> {
    let mut list = Vec::new();
    if install {
        list.push(vec![
            "install".into(),
            "--formula".into(),
            "--skip-link".into(),
            to.into(),
        ]);
    }
    list.push(vec!["unlink".into(), "--formula".into(), from.into()]);
    list.push(vec!["link".into(), "--formula".into(), to.into()]);
    list
}

fn linked(prefix: &Path, id: &str) -> PathBuf {
    prefix.join("var/homebrew/linked").join(token(id))
}

fn switch(
    mut call: impl FnMut(&[&str]) -> Result<String, String>,
    from: &str,
    to: &str,
    check: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    call(&["unlink", "--formula", from])?;
    let link = call(&["link", "--formula", to]);
    let linked = link.is_ok();
    let result = link.and_then(|_| check());
    if let Err(mut error) = result {
        if linked && let Err(e) = call(&["unlink", "--formula", to]) {
            error.push_str(&format!("\nbrew unlink --formula {to}\n{e}"));
        }
        if let Err(e) = call(&["link", "--formula", from]) {
            error.push_str(&format!("\nbrew link --formula {from}\n{e}"));
        }
        return Err(error);
    }
    Ok(())
}

pub(super) fn prepare(
    p: &Package,
    target: &str,
    confirmed: Option<&str>,
) -> Result<Option<String>, String> {
    if !allowed(p, target) || !targets(p, true)?.iter().any(|id| id == target) {
        return Err("stale".into());
    }
    let prefix = &crate::local_paths::brew_prefix();
    let old = root(p)?;
    let from = qualified(p);
    let old_link = linked(prefix, &from);
    let new_link = linked(prefix, target);
    if old_link.canonicalize().ok().as_ref() != Some(&old) || new_link.is_symlink() {
        return Err("noCommands".into());
    }
    let commands = active_commands(prefix, &old)?;
    let dest = metadata(target, false)?;
    let install = dest.current.is_empty();
    if dest.pinned || dest.latest.is_empty() {
        return Err("stale".into());
    }
    if install {
        if prefix.join("Cellar").join(token(target)).exists() {
            return Err("stale".into());
        }
    } else {
        check_commands(&root(&dest)?, &commands)?;
    }
    let version = if install { &dest.latest } else { &dest.current };
    let names = commands
        .iter()
        .map(|path| path.display().to_string())
        .collect::<Vec<_>>()
        .join(", ");
    let notes = format!(
        "{}\n→ {target} · {version}\n{}\n{}\n{names}",
        p.homepage, dest.description, dest.homepage
    );
    let plan = plan_text(p, &steps(&from, target, install), &notes);
    if !tools::checked(&plan, confirmed)? {
        return Ok(Some(plan));
    }
    if install {
        tools::call(&["install", "--formula", "--skip-link", target])?;
    }
    let actual = metadata(target, false)?;
    if actual.current != *version
        || actual.pinned
        || new_link.is_symlink()
        || old_link.canonicalize().ok().as_ref() != Some(&old)
        || active_commands(prefix, &old)? != commands
        || inspect(p)?.pinned
    {
        return Err("stale".into());
    }
    let new = root(&actual)?;
    check_commands(&new, &commands)?;
    switch(tools::call, &from, target, || {
        if new_link.canonicalize().ok().as_ref() != Some(&new)
            || !commands.iter().all(|path| {
                new.join(path).canonicalize().is_ok_and(|dest| {
                    dest.starts_with(&new)
                        && prefix.join(path).canonicalize().ok().as_ref() == Some(&dest)
                })
            })
        {
            return Err("linkFailed".into());
        }
        Ok(())
    })?;
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mapping_requires_a_distinct_formula_and_tap() {
        let mut p = catalog_package("joynik/tap/pi", false);
        p.current = "1.10.0".into();
        let target = "homebrew/core/pi-coding-agent";
        assert!(allowed(&p, target));
        for id in [
            "homebrew/core/pi",
            "joynik/tap/other",
            "--bad/a/b",
            "other/../demo",
            "pi-coding-agent",
        ] {
            assert!(!allowed(&p, id));
        }
        p.cask = true;
        assert!(!allowed(&p, target));
    }
    #[test]
    fn pi_plan_stages_before_unlink_and_never_uninstalls() {
        let plan = steps("joynik/tap/pi", "homebrew/core/pi-coding-agent", true);
        assert_eq!(
            plan[0],
            [
                "install",
                "--formula",
                "--skip-link",
                "homebrew/core/pi-coding-agent"
            ]
        );
        assert_eq!(plan[1][0], "unlink");
        assert_eq!(plan[2][0], "link");
        assert_eq!(
            steps("a/b/pi", "homebrew/core/pi-coding-agent", false).len(),
            2
        );
    }
    #[test]
    fn failed_verification_restores_previous_links() {
        let mut log = vec![];
        assert!(
            switch(
                |args| {
                    log.push(args.join(" "));
                    Ok(String::new())
                },
                "old",
                "new",
                || Err("linkFailed".into())
            )
            .is_err()
        );
        assert_eq!(
            log,
            [
                "unlink --formula old",
                "link --formula new",
                "unlink --formula new",
                "link --formula old"
            ]
        );
    }
    #[test]
    fn missing_executable_blocks_switch() {
        assert!(check_commands(Path::new("/not-a-real-keg"), &[PathBuf::from("bin/pi")]).is_err());
    }
}
