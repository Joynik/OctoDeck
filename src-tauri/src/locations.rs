use std::{
    path::{Path, PathBuf},
    process::Command,
};

fn config(home: &Path, id: &str) -> Option<PathBuf> {
    let relative = match id {
        "git" => ".gitconfig",
        "neovim" => ".config/nvim/init.lua",
        "vim" => ".vimrc",
        "tmux" => ".tmux.conf",
        "starship" => ".config/starship.toml",
        "fish" => ".config/fish/config.fish",
        "zsh" => ".zshrc",
        "mise" => ".config/mise/config.toml",
        "alacritty" => ".config/alacritty/alacritty.toml",
        "wezterm" => ".wezterm.lua",
        "ghostty" => ".config/ghostty/config",
        _ => return None,
    };
    let path = home.join(relative).canonicalize().ok()?;
    (path.starts_with(home) && path.is_file()).then_some(path)
}

fn local(home: &Path, path: &Path) -> Option<PathBuf> {
    if !path.is_absolute() || !allowed(home, path) {
        return None;
    }
    let path = path.canonicalize().ok()?;
    allowed(home, &path).then_some(path)
}
fn allowed(home: &Path, path: &Path) -> bool {
    crate::local_paths::get("appdir").is_some_and(|dir| path.starts_with(dir))
        || [
            "/System/Applications",
            "/opt/homebrew",
            "/Applications",
            "/usr/local",
        ]
        .iter()
        .any(|base| path.starts_with(base))
        || [
            "Applications",
            ".cargo",
            ".bun",
            ".local",
            ".cache",
            ".npm",
            ".pub-cache",
            "go",
            "Library/Android",
            "Library/Caches",
            "Library/Python",
            ".config",
            ".agents",
            ".codex/skills",
            ".claude/skills",
            ".cursor/skills",
            ".gemini/skills",
            ".pi/agent/skills",
            ".skills-manager/skills",
            ".pyenv/versions",
            "Library/pnpm",
        ]
        .iter()
        .any(|base| path.starts_with(home.join(base)))
}

#[tauri::command]
pub(crate) async fn package_location(
    config_id: Option<String>,
    path: Option<PathBuf>,
    reveal: bool,
) -> Result<Option<PathBuf>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let home = crate::storage::home().map_err(|e| e.to_string())?;
        let found = match (config_id, path) {
            (Some(id), None) => config(&home, &id),
            (None, Some(file)) => local(&home, &file),
            _ => None,
        };
        if reveal {
            let file = found.as_ref().ok_or("Unavailable")?;
            if !Command::new("/usr/bin/open")
                .arg("-R")
                .arg(file)
                .status()
                .map_err(|e| e.to_string())?
                .success()
            {
                return Err("Finder".into());
            }
        }
        Ok(found)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn config_and_links_stay_in_known_locations() {
        let home = std::env::temp_dir()
            .canonicalize()
            .unwrap()
            .join(format!("atlas-links-{}", std::process::id()));
        let dir = home.join(".config");
        std::fs::create_dir_all(&dir).unwrap();
        let file = home.join(".gitconfig");
        std::fs::write(&file, "").unwrap();
        assert_eq!(config(&home, "git"), Some(file));
        assert!(config(&home, "../git").is_none());
        std::os::unix::fs::symlink("/etc/hosts", dir.join("starship.toml")).unwrap();
        assert!(config(&home, "starship").is_none());
        assert!(local(&home, &dir.join("starship.toml")).is_none());
        assert!(local(&home, Path::new("relative")).is_none());
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn allows_only_manager_subtrees() {
        let home = Path::new("/Users/example");
        for path in [
            ".codex/skills/example",
            "Library/pnpm/global",
            ".pyenv/versions/3.14",
        ] {
            assert!(allowed(home, &home.join(path)));
        }
        for path in [".codex/auth.json", "Library/Keychains", ".pyenv/plugins"] {
            assert!(!allowed(home, &home.join(path)));
        }
    }
}
