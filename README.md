# ![OctoDeck icon](assets/octodeck-64.png) OctoDeck

[![Latest release][release-badge]][releases]
![macOS 15 or later][mac-badge]
![Apple silicon][chip-badge]
[![Homebrew cask][brew-badge]](https://github.com/Joynik/homebrew-tap)

**One place to manage your Mac’s apps, packages, and developer tools.**

[Install](#install) · [Download DMG][releases] · [What’s new](CHANGELOG.md) ·
[Report an issue](https://github.com/Joynik/OctoDeck/issues/new)

![OctoDeck in light mode showing installed Homebrew packages and the details of a selected app](screenshots/octodeck-en-light.png)

## Explore your Mac

OctoDeck opens on the Dashboard. Compare installed packages, available updates, pinned versions, and
disk usage by ecosystem. Cached data appears first. Checks run in stages while you navigate.

Open **Update center** to filter updates by release type. **Review plan** shows every selection,
including packages hidden by filters. Check Homebrew dependencies, services and earlier releases.
Confirm major changes separately. **Manager health** shows the latest check and duration. If a check
fails, you can see the last successful read and retry.

Use **Command conflicts** to compare copies of the same command. The first match uses the app’s
search path, which can differ from your terminal. **Free up space** previews old versions, caches
and unused dependencies. The scan leaves files in place.

Use the left rail to open Dashboard, History, shared favorites, or News. Choose an ecosystem to see
its managers in the second column. Python includes uv tool, uvx, pip, and pipx. JavaScript includes
npm, npx, Bun, bunx, and pnpm. Rust includes Cargo and rustup. Mobile Development groups Dart and
the Android SDK.

Open **Settings → Package managers** to check installed versions, enable available tools, or reorder
visible groups. Homebrew and Mac App Store are enabled by default when available. Hiding a manager
preserves its packages and favorites. Use **Settings → Appearance** to choose a theme, change the
default orange accent, and customize icons and labels.

Use **Queue** in the toolbar to inspect pending operations. Confirm **Add to queue** to schedule a
change while another job runs. Jobs run sequentially. A failed job does not block the next one.
Hover over the output icon at the right end of the bottom bar to inspect the current command.

After an interruption, open **Recover queue** beside **Queue** in the toolbar. OctoDeck stores
pending work locally. Review and confirm each supported operation again. Check other tasks in their
manager. For a saved package snapshot, compare versions and sources before installing missing
packages. Packages outside the snapshot stay installed.

**Find apps worth keeping.** Browse the Homebrew catalog by category, see what’s popular, or look
through recent additions. Save an app to Favorites even if you’re not ready to install it. Favorites
stay on your list after you uninstall an app.

**Review updates at your own pace.** Compare versions, read GitHub release notes, and follow
projects you care about in News. Update a single Homebrew package or select several at once. If you
need to stay on a particular version, you can pin it. OctoDeck only runs while it’s open and never
installs updates automatically.

**Understand what depends on what.** Before removing a Homebrew formula, see which installed
packages still use it. You can also manage taps and services, export a Brewfile, and preview what a
cleanup would remove.

## Beyond Homebrew

| Manager | What you can do |
| --- | --- |
| **Cargo · npm · Bun · uv tool** | Search registries, manage global tools, and check for updates. |
| **Go** | Inspect commands in GOBIN. Install by full command path, upgrade, or move verified binaries to Trash. |
| **Ollama** | Inspect models, check for updates, download by tag, and remove local models. Use **Start Ollama** to open the app or run a local server on 127.0.0.1:11434. |
| **mise** | Browse the registry and install or remove tool versions. Updates install alongside existing versions and preserve the active configuration. |
| **pnpm** | Search and manage global packages. Shared installation groups are view-only. |
| **Android SDK** | Browse, install, update, and remove SDK components with sdkmanager. Requires Java and Android command-line tools. Accept licenses separately. |
| **Dart** | Activate global tools by exact pub.dev name, update hosted tools, and deactivate packages. |
| **Python · pip** | Select a global Python interpreter and manage pip packages in writable, unmanaged installations. |
| **Python · pipx** | Install, update, and remove CLI tools in separate pipx environments. |
| **bunx** | View cached tools and check unpinned versions using npm. Cache entries are read-only. |
| **npx · uvx** | Browse cached tools and compare versions with published releases. |
| **skills.sh** | Review descriptions and security checks before installing skills globally. |
| **Mac App Store** | Check for updates with mas and open store pages for app details. |

Go accepts a command path such as `golang.org/x/tools/gopls`. Go verifies the path at installation.
Local builds and replaced modules are view-only. Dart uses the global tool list, including Flutter
tools, and leaves project dependencies alone.

Python uses the selected interpreter's global site-packages. Project environments, user-site
packages and system Python are outside this view. Externally managed installations are read-only.
Install pipx separately to manage isolated tools. The pip catalog accepts exact PyPI names.

You only need the managers you use. Switch between a compact list and cards, choose a light or dark
theme, and use OctoDeck in English, Russian, or Ukrainian.

## Install

OctoDeck requires a Mac with Apple silicon running macOS 15 Sequoia or later.

```sh
brew install --cask joynik/tap/octodeck
```

The cask removes the macOS quarantine attribute after installation. Version 0.1.0 still ships under
the previous name, ToolAtlas. The screenshot shows the current development build.

You can also [download the DMG](https://github.com/Joynik/OctoDeck/releases/latest) and drag the app
into Applications. Public builds use an ad hoc signature and are not notarized. macOS may ask for
confirmation when you first open the app.

## Your data

OctoDeck stores preferences in `~/.config/octodeck/settings.json` and command history in
`~/.config/octodeck/logs/operations.json`. On first launch it imports existing ToolAtlas settings,
local paths, security rules and history. It leaves the original files in place. You can back up
portable preferences to a private GitHub repository from Settings.

For external caches, open **Settings → Disk access**. Choose **Request access** to check supported
folders. If macOS previously denied access, review **Files and Folders** and retry. The new app
identifier may require fresh permission.

Package details can use public registries and GitHub. The screenshot uses sample data.

[releases]: https://github.com/Joynik/OctoDeck/releases/latest
[release-badge]: https://img.shields.io/github/v/release/Joynik/OctoDeck?style=flat-square&label=release&color=c9430b
[mac-badge]: https://img.shields.io/badge/macOS-15%2B-34343d?style=flat-square&logo=apple
[chip-badge]: https://img.shields.io/badge/Apple-silicon-c9430b?style=flat-square
[brew-badge]: https://img.shields.io/badge/Homebrew-cask-b45309?style=flat-square&logo=homebrew&logoColor=white
