# ToolAtlas

See what’s installed on your Mac and what’s ready to update. Choose a package manager in the
sidebar, then select a package to see its version, where it came from, and what you can do with it.
ToolAtlas runs only while you have it open. You decide when to install updates.

![Installed Homebrew apps and packages in light mode](screenshots/homebrew.png)

## Install

ToolAtlas requires a Mac with Apple silicon running macOS 15 Sequoia or later.

```sh
brew install --cask joynik/tap/toolatlas
```

The Homebrew cask removes the macOS quarantine attribute from ToolAtlas.app after installation.

You can also [download the DMG](https://github.com/Joynik/ToolAtlas/releases/latest) and drag
ToolAtlas into Applications. ToolAtlas uses an ad hoc signature and has not been notarized by Apple.
macOS may ask for confirmation the first time you open it.

## What you can do

- **Homebrew.** Browse apps by category, inspect dependencies, and manage taps and services. Preview
  what Homebrew will remove before you run a cleanup.
- **Developer tools.** Check global packages across Cargo, npm, Bun, and uv tool. Browse the npx and
  uvx caches, compare versions, and follow GitHub releases.
- **Mac App Store and skills.sh.** Find apps with mas and open them in the App Store. Read skill
  descriptions and review security checks before installing a skill globally.

![A pinned package in the npx cache with version details and weekly downloads in dark mode](screenshots/npx.png)

The screenshots use sample data. You only need the package managers you use. When you open a
package, ToolAtlas may look up its details in a public registry and on GitHub. Your settings,
favorites, and subscriptions stay on your Mac in `~/.config/toolatlas/settings.json`.

[What’s new](CHANGELOG.md) · [Report an issue](https://github.com/Joynik/ToolAtlas/issues/new)
