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

Switch tabs or open Settings while lists refresh. ToolAtlas displays the last Homebrew inventory at
startup and keeps other manager lists in memory during the session.

ToolAtlas checks for installed managers at startup and when you open Settings. Use **Check again**
to refresh local versions. Android SDK shows the command-line tools revision. The skills.sh entry
shows the npx version. Missing managers are disabled. Only available tools appear in grouped
sections.

Use the **History** icon in the toolbar to open the shared log. Click it again to return. Use the
**Queue** icon to see active and waiting package operations. Confirm **Add to queue** to schedule
another change. Jobs run one at a time in submission order. Remove waiting jobs with **×**. The next
job starts even if the previous job fails. The queue lasts for the current session.

The bottom bar shows the active manager and command across all sections. Click it to expand the
latest output. Open **Queue** above to inspect waiting jobs. ToolAtlas remembers filters and scroll
positions for each Homebrew package tab until you quit.

When Homebrew offers a missing tool, click **Install** in Settings. Review the package name, version
and command before confirming. ToolAtlas checks the installation and unlocks the switch. For
example, Rust provides Cargo and Flutter provides Dart.

Homebrew and Mac App Store are visible by default when available. Enable other sources in
**Settings → Package managers**. Keep at least one source visible. Hiding a source keeps its
packages and favorites.

Forgot whether you installed a command with Homebrew, Cargo, or npm? Switch between managers in the
left column and select a package to see its source, installed version, and available updates. Select
**uv** for uv tool and uvx, **npm** for npm and npx, or **Bun** for Bun and bunx. Each has its own
menu in the second column. Badges count known updates from checks in the current session. Click a
badge to open updates. Choose original logos or ToolAtlas icons and show or hide their labels in
**Settings → Interface**.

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
| **Go** | Inspect commands in GOBIN. Install by full command path, upgrade, or move verified binaries to Trash. |
| **Ollama** | List local models, download by name or tag, pull again, and remove models. Use **Start Ollama** to open the app or run a local server on 127.0.0.1:11434. |
| **mise** | Browse the registry and install or remove tool versions. Updates install alongside existing versions and preserve the active configuration. |
| **pnpm** | Search and manage global packages. Shared installation groups are view-only. |
| **Android SDK** | Browse, install, update, and remove SDK components with sdkmanager. Requires Java and Android command-line tools. Accept licenses separately. |
| **Dart** | Activate global tools by exact pub.dev name, update hosted tools, and deactivate packages. |
| **Python · pip** | Select a global Python interpreter and manage pip packages in writable, unmanaged installations. |
| **Python · pipx** | Install, update, and remove CLI tools in separate pipx environments. |
| **bunx** | View cached tools and check unpinned versions using npm. Cache entries are read-only. |
| **npx · uvx** | Browse cached tools and compare versions with published releases. |
| **skills.sh** | Review descriptions and security checks before installing skills globally. |
| **Mac App Store** | Find apps with mas and open their store pages to install or update them. |

Go accepts a command path such as `golang.org/x/tools/gopls`. Go verifies the path at installation.
Local builds and replaced modules are view-only. Dart uses the global tool list, including Flutter
tools, and leaves project dependencies alone.

Python uses the selected interpreter's global site-packages. Project environments, user-site
packages and system Python are outside this view. Externally managed installations are read-only.
Install pipx separately to manage isolated tools. The pip catalog accepts exact PyPI names.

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
