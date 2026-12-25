# Changelog

## Unreleased

### Added

- Follow active commands in a shared bottom bar and expand their live output.
- Restore Homebrew tab filters and scroll positions during the session.
- Render only visible rows and a small buffer in large package tables.
- Queue package changes, track the active manager, and remove waiting jobs from the toolbar.
- Keep both navigation columns accessible during installs, updates, and removals.
- Show local tool versions alongside manager status in Settings.
- Install missing managers from official Homebrew packages directly in Settings.
- Check installed managers in Settings, disable missing tools, and offer to start Ollama when
  stopped.
- Download Ollama models by name with progress and manage local models.
- Manage mise tool versions, pnpm global packages, and Android SDK components.
- Choose visible managers in Settings. Homebrew and Mac App Store are visible by default.
- Manage Go commands, globally activated Dart tools, global pip packages and pipx tools.
- Browse the bunx cache under Bun and check for newer npm releases without running cached tools.
- Switch managers from a persistent sidebar. Open known updates from the count on each logo.
- Choose original logos or OctoDeck icons and toggle their labels under Settings → Appearance.

### Changed

- Renamed ToolAtlas to OctoDeck. The first launch imports existing preferences and history.
- Added the octopus icon and a default orange accent. Existing accent selections are preserved.
- Keep navigation and Settings available during background reads. Reuse pending requests and display
  cached manager inventories while refreshing.
- Group uv tool with uvx and npm with npx, keeping separate navigation for each.

## 0.1.0 — 2026-12-15

### Fixed

- Match the manager menu width and font to the trigger and open the list below it.
- Discard stale action previews, reject invalid Homebrew responses and skip hidden discovery
  requests.
- Ignore stale skill records and block installation over an existing skill directory.
- Suppress unrelated registry updates for uv tools installed from direct URLs or pinned versions.
- Match Homebrew row selection across managers without outlining package names on hover.
- Accept npm version responses wrapped in a single-item array. Route errors to the notification
  bell.
- Show update availability in installed global package lists and discover skills across agent
  directories.
- Keep navigation icons matched to their sections when the menu order changes.

### Changed

- Localize the Brewfile picker and align its action with the filename.
- Group versioned tap packages and prefer the stable unversioned entry.
- Refresh only the affected tap after trust changes. Reuse fresh inventory when opening the catalog
  and avoid reloading packages after service actions and cache cleanup.
- Show tool output in the inspector and use icon actions for Brewfile, cleanup and diagnostics.
- Allow switching adoption previews without cancelling the previous selection.
- Preview Cask cleanup rules and support uninstalling all installed Formula versions.
- Add category icons, compact trust actions and separate 30, 90 and 365-day recent Cask filters.
- Use CaskFlow for Cask categories, additional AI tags, tap aliases, fallback icons and added dates.
  Bundle category data for offline use and refresh the cache at launch when stale.
- Switch between All, Formula and Cask above package lists and combine both Homebrew charts.
- Show package details for expanded taps and offer trust previews in Homebrew notifications.
- Move service details, adoption previews, release notes and tool results into the inspector.
- Group the target version with its action, open package websites in the default browser and show
  365-day install counts for recent Casks.
- Store preferences, favorites, subscriptions and exclusions in `~/.config/octodeck/settings.json`.
  Import existing settings on first launch. Keep the operation log and inventory cache separate.
- Move long versions above action buttons and show installation paths and dependencies in Overview.
- Use an eye icon for adoption previews.
- Separate Homebrew notifications into rows with icons for errors, warnings and information.
- Use a compact three-pane Homebrew browser with resizable panels, package icons and version
  changes.
- Anchor package actions to the selected row or inspector and preserve removal confirmations.
- Show service and tap actions as labeled icons.
- Open appearance and language settings from the gear button. Switch views with the adjacent icon.
- Keep Formula and Cask labels unchanged in all languages.

### Added

- Find the installed version and the issue tracker in Settings → About OctoDeck.
- Show version-specific registry details, download trends and GitHub statistics for npm, npx, Bun,
  Cargo, uv tool and uvx. Share release subscriptions across managers.
- Browse uvx cache entries, select a cached version and check manager folder access.
- Show skills.sh metadata and audit links. Install globally into the universal skills directory.
- Access package actions from each global manager row and inspect uv installation sources.
- Inspect and manage single-package npx cache entries, including exact version pins.
- Switch between Homebrew, Cargo, uv tool, Bun, npm, Mac App Store and skills.sh.
- Browse global packages, check updates and preview changes. Manage tracked global skills, search
  skills.sh or paste a skill URL. Use mas for App Store metadata and links.
- Browse favorites together or by catalog category with counts for matching favorites.
- Filter local Homebrew receipt changes by package type and calendar dates, including terminal
  operations.
- Match differently named Formulae across taps and switch command links with a verified preview.
- Preview Formula version installs, link changes, Cask variants and verified Cask history.
- Show pinned packages in lists and cards. Keep pinning manual.
- Save preferred taps separately from installed sources and verify explicit source upgrades.
- Browse and search tap contents, filter installed packages and identify Cask download hosts.
- Follow GitHub projects from the Release tab and read their release notes in Library → News.
- Browse categories, Homebrew install charts, recent Casks and persistent favorites.
- Inspect local signature, Gatekeeper and quarantine status on demand.
- Customize typography, density and hover motion. Read Homebrew warnings from the bell.
- Manage taps and user services, inspect Homebrew diagnostics and update repository metadata.
- Preview cleanup, import Brewfile entries and adopt matching applications with confirmation.
- Export a Brewfile without overwriting existing files.
- Filter packages by source, category and status. Exclude packages locally and retry failed updates.
- Show local application icons, optional screenshots, command progress and recent operation history.
- Inspect package dependencies and pin or unpin installed formulae and casks.
- Confirm reinstallation or preview and confirm removal without automatic dependency removal.
- Select multiple Homebrew updates and review the result for each package.
- Browse installed Homebrew formulae and casks, check available updates and search the catalog.
- Install or update an individual package from its details panel.
- Choose a table or cards, six accent colors and system, light or dark appearance.
- Switch between English, Russian and Ukrainian.
