# ![ToolAtlas icon](assets/mark.svg) ToolAtlas

[![Latest release][release-badge]][releases]
![macOS 15 or later][mac-badge]
![Apple silicon][chip-badge]
[![Homebrew cask][brew-badge]](https://github.com/Joynik/homebrew-tap)

**One place to manage your Mac’s apps, packages, and developer tools.**

[Install](#install) · [Download DMG][releases] · [What’s new](CHANGELOG.md) ·
[Report an issue](https://github.com/Joynik/ToolAtlas/issues/new)

![ToolAtlas in light mode showing installed Homebrew packages and the details of a selected app](screenshots/toolatlas-en-light.png)

## Explore your Mac

Forgot whether you installed a command with Homebrew, Cargo, or npm? Switch between managers in the
sidebar and select a package to see its source, installed version, and available updates.

**Find apps worth keeping.** Browse the Homebrew catalog by category, see what’s popular, or look
through recent additions. Save an app to Favorites even if you’re not ready to install it. Favorites
stay on your list after you uninstall an app.

**Review updates at your own pace.** Compare versions, read GitHub release notes, and follow
projects you care about in News. Update a single Homebrew package or select several at once. If you
need to stay on a particular version, you can pin it. ToolAtlas only runs while it’s open and never
installs updates automatically.

**Understand what depends on what.** Before removing a Homebrew formula, see which installed
packages still use it. You can also manage taps and services, export a Brewfile, and preview what a
cleanup would remove.

## Beyond Homebrew

| Manager | What you can do |
| --- | --- |
| **Cargo · npm · Bun · uv tool** | Search registries, manage global tools, and check for updates. |
| **npx · uvx** | Browse cached tools and compare versions with published releases. |
| **skills.sh** | Review descriptions and security checks before installing skills globally. |
| **Mac App Store** | Find apps with mas and open their store pages to install or update them. |

You only need the managers you use. Switch between a compact list and cards, choose a light or dark
theme, and use ToolAtlas in English, Russian, or Ukrainian.

## Install

ToolAtlas requires a Mac with Apple silicon running macOS 15 Sequoia or later.

```sh
brew install --cask joynik/tap/toolatlas
```

The Homebrew cask removes the macOS quarantine attribute from ToolAtlas.app after installation.

You can also [download the DMG](https://github.com/Joynik/ToolAtlas/releases/latest) and drag
ToolAtlas into Applications. ToolAtlas uses an ad hoc signature and has not been notarized by Apple.
macOS may ask for confirmation the first time you open it.

## Your data

Your settings, favorites, and subscriptions stay on your Mac. To back them up, copy
`~/.config/toolatlas/settings.json`. When you open a package, ToolAtlas may look up its details in a
public registry and on GitHub. The screenshot above uses sample data.

[releases]: https://github.com/Joynik/ToolAtlas/releases/latest
[release-badge]: https://img.shields.io/github/v/release/Joynik/ToolAtlas?style=flat-square&label=release&color=6741e8
[mac-badge]: https://img.shields.io/badge/macOS-15%2B-34343d?style=flat-square&logo=apple
[chip-badge]: https://img.shields.io/badge/Apple-silicon-6741e8?style=flat-square
[brew-badge]: https://img.shields.io/badge/Homebrew-cask-b45309?style=flat-square&logo=homebrew&logoColor=white
