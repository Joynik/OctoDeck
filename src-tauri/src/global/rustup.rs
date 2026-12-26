use super::{Item, execute, journal, part, program};
fn read(args: &[&str]) -> Result<String, String> {
    let out = journal::query(
        program("rustup")?
            .env("RUSTUP_AUTO_INSTALL", "0")
            .args(args),
        25,
    )
    .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err("unchecked: rustup".into());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}
fn channel(s: &str) -> bool {
    part(s)
        && !s.contains("..")
        && matches!(s.split('-').next(), Some("stable" | "nightly" | "beta"))
}
fn toolchains(text: &str) -> Vec<Item> {
    text.lines()
        .filter_map(|line| {
            let name = line.split_whitespace().next()?;
            if !part(name) || line.starts_with("no installed") {
                return None;
            }
            let protected = line.contains("active") || line.contains("default");
            Some(Item {
                id: format!("toolchain/{name}"),
                name: name.into(),
                detail: line.into(),
                current: name.into(),
                managed: channel(name),
                upgradable: channel(name),
                pinned: protected,
                ..Item::default()
            })
        })
        .collect()
}
fn entries(kind: &str, chain: &str, text: &str, search: Option<&str>) -> Vec<Item> {
    let spec = chain.split_once('-').map_or("", |(_, s)| s);
    let host = match spec.split_at_checked(11) {
        Some((date, target))
            if date.bytes().enumerate().all(|(i, b)| {
                if matches!(i, 4 | 7 | 10) {
                    b == b'-'
                } else {
                    b.is_ascii_digit()
                }
            }) =>
        {
            target
        }
        _ => spec,
    };
    text.lines()
        .filter_map(|line| {
            let name = line.split_whitespace().next()?;
            if !part(name) || name.contains("..") {
                return None;
            }
            let installed = line.contains("(installed)");
            if search.map_or(!installed, |q| !name.contains(q)) {
                return None;
            }
            if kind == "component" && name.starts_with("rust-std-") {
                return None;
            }

            let protected = if kind == "target" {
                name == host
            } else {
                ["cargo-", "rustc-"]
                    .iter()
                    .any(|prefix| name.starts_with(prefix))
            };
            Some(Item {
                id: format!("{kind}/{chain}/{name}"),
                name: name.into(),
                detail: format!("{kind} · {chain}"),
                current: if installed {
                    chain.into()
                } else {
                    String::new()
                },
                managed: !protected,
                ..Item::default()
            })
        })
        .collect()
}
fn filter_chains(rows: &mut Vec<Item>, names: &[String], search: Option<&str>) {
    if let Some(term) = search {
        rows.retain(|p| p.name.contains(term));
        let short = term
            .strip_suffix("-aarch64-apple-darwin")
            .or_else(|| term.strip_suffix("-x86_64-apple-darwin"))
            .unwrap_or(term);
        let native = format!("{term}-{}-apple-darwin", std::env::consts::ARCH);
        let target = if term == short { native.as_str() } else { term };
        if matches!(short, "stable" | "beta" | "nightly")
            && !names.iter().any(|n| n == term || n == target)
        {
            rows.push(Item {
                id: format!("toolchain/{target}"),
                name: target.into(),
                managed: true,
                ..Item::default()
            });
        }
    }
}
fn inventory(search: Option<&str>) -> Result<Vec<Item>, String> {
    let mut rows = toolchains(&read(&["toolchain", "list"])?);
    let names: Vec<_> = rows
        .iter()
        .filter(|p| p.managed)
        .map(|p| p.name.clone())
        .collect();
    filter_chains(&mut rows, &names, search);
    for name in names {
        for kind in ["component", "target"] {
            let output = read(&[kind, "list", "--toolchain", &name])?;
            rows.extend(entries(kind, &name, &output, search));
        }
    }
    Ok(rows)
}
pub(super) fn list() -> Result<Vec<Item>, String> {
    inventory(None)
}
pub(super) fn search(term: &str) -> Result<Vec<Item>, String> {
    inventory(Some(term.trim()))
}
pub(super) fn check(items: &mut [Item]) -> Result<(), String> {
    let data = read(&["check"])?;
    for row in items.iter_mut().filter(|p| p.upgradable) {
        if let Some(line) = data
            .lines()
            .find(|s| s.split_whitespace().next() == Some(row.name.as_str()))
            && let Some((_, latest)) = line.rsplit_once(" -> ")
        {
            row.latest = latest.trim().into();
        }
    }
    Ok(())
}
pub(super) fn args<'a>(op: &str, id: &'a str, rows: &[Item]) -> Result<Vec<&'a str>, String> {
    let item = rows
        .iter()
        .find(|p| p.id == id && p.managed)
        .ok_or("stale")?;
    if (op == "install") != item.current.is_empty() || op == "remove" && item.pinned {
        return Err("stale".into());
    }
    let parts = id.split('/').collect::<Vec<_>>();
    match (op, parts.as_slice()) {
        ("install", ["toolchain", name]) if channel(name) => {
            Ok(vec!["toolchain", "install", name, "--no-self-update"])
        }
        ("upgrade", ["toolchain", name]) if channel(name) => {
            Ok(vec!["update", name, "--no-self-update"])
        }
        ("remove", ["toolchain", name]) if channel(name) => {
            Ok(vec!["toolchain", "uninstall", name])
        }
        ("install" | "remove", [kind @ ("target" | "component"), chain, name])
            if channel(chain) && part(name) =>
        {
            Ok(vec![
                kind,
                if op == "install" { "add" } else { "remove" },
                name,
                "--toolchain",
                chain,
            ])
        }
        _ => Err("invalid".into()),
    }
}
pub(super) fn action(op: &str, id: &str, confirmed: Option<String>) -> Result<String, String> {
    let term = id.rsplit('/').next().filter(|v| part(v)).ok_or("invalid")?;
    let rows = inventory(Some(term))?;
    let args = args(op, id, &rows)?;
    let mut cmd = program("rustup")?;
    cmd.args(&args).env("RUSTUP_AUTO_INSTALL", "0");
    execute(cmd, format!("rustup {}", args.join(" ")), confirmed)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restore_missing_toolchain_by_full_name() {
        let host = format!("stable-{}-apple-darwin", std::env::consts::ARCH);
        let name = host.as_str();
        let id = format!("toolchain/{name}");
        let mut rows = toolchains("no installed toolchains");
        filter_chains(&mut rows, &[], Some(name));
        assert_eq!(
            args("install", &id, &rows).unwrap(),
            ["toolchain", "install", name, "--no-self-update"]
        );
        for term in [name, "stable", "stable-foo", "stable-../bad"] {
            let mut installed = toolchains(name);
            filter_chains(&mut installed, &[name.into()], Some(term));
            assert!(installed.iter().all(|row| !row.current.is_empty()));
        }
    }
    #[test]
    fn rolling_channel_is_available_alongside_dated_and_foreign_builds() {
        for name in [
            "nightly-2026-01-01-aarch64-apple-darwin",
            "nightly-x86_64-unknown-linux-gnu",
        ] {
            let mut rows = toolchains(name);
            filter_chains(&mut rows, &[name.into()], Some("nightly"));
            let target = format!("nightly-{}-apple-darwin", std::env::consts::ARCH);
            let id = format!("toolchain/{target}");
            assert_eq!(args("install", &id, &rows).unwrap()[2], target);
            assert!(rows.iter().any(|p| p.id == id && p.name == target));
        }
    }
    #[test]
    fn dated_toolchain_keeps_only_host_target_protected() {
        let rows = entries(
            "target",
            "nightly-2026-01-01-aarch64-apple-darwin",
            "aarch64-apple-darwin (installed)\nwasm32-unknown-unknown (installed)",
            None,
        );
        assert!(args("remove", &rows[0].id, &rows).is_err());
        assert!(args("remove", &rows[1].id, &rows).is_ok());
    }
    #[test]
    fn pins_active_toolchain_and_targets_are_scoped() {
        let chains = toolchains(
            "stable-aarch64-apple-darwin (active, default)\nnightly-aarch64-apple-darwin\n",
        );
        assert!(args("remove", &chains[0].id, &chains).is_err());
        assert_eq!(
            args("upgrade", &chains[0].id, &chains).unwrap()[2],
            "--no-self-update"
        );
        let rows = entries(
            "target",
            &chains[0].name,
            "aarch64-apple-darwin (installed)\nwasm32-unknown-unknown",
            Some(""),
        );
        assert!(args("remove", &rows[0].id, &rows).is_err());
        assert_eq!(
            args("install", &rows[1].id, &rows).unwrap(),
            [
                "target",
                "add",
                "wasm32-unknown-unknown",
                "--toolchain",
                "stable-aarch64-apple-darwin"
            ]
        );
        assert!(args("install", "target/stable/--help", &rows).is_err());
    }
}
