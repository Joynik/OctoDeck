# Changelog

## Unreleased

## 0.5.0 — 2026-12-30

### Added

- Compare app versions up to the first comma for individual Homebrew Casks without hiding updates
  confirmed by Homebrew.
- Show mise version requests next to tools. Check for updates within the requested branch and skip
  exact pins in individual and batch updates.

### Fixed

- Detect Dart provided by mise, including Flutter installations, when the macOS app starts without
  the terminal's search path.

## 0.4.0 — 2026-12-26

### Added

- Manage snapshots and editable collections on separate pages with import, export and deletion.
- Return from Homebrew categories, dependencies, catalog shortcuts and Mac app adoption.
- Inspect the last queued operation from the bottom bar.

### Changed

- Rank package names ahead of descriptions, prefer installed catalog entries and keep different
  sources and package types separate.
- Use consistent package controls and explain pinned versions and active Rust toolchains.
- Confirm removal of tags used by packages and remove unused tags immediately.

### Fixed

- Keep package lists in place during checks and keep command output out of package details.
- Show filled stars in shared favorites and allow another check for Android SDK updates.
- Label Homebrew reinstalls correctly. Distinguish missing Go tools from a missing workspace and
  abbreviate home paths in Disk access.

## 0.3.0 — 2026-12-26

### Added

- Review updates across managers, filter by release type and inspect the impact of Homebrew updates.
- Check manager health, compare duplicate commands and preview disk cleanup from the Dashboard.
- Review interrupted queue items after restarting and compare package sources when restoring
  snapshots.

### Changed

- Use the same package tables and selection controls in Update center and collections. Navigate
  grouped controls with the arrow keys. Open queue recovery from the toolbar.
- Page update lists, load details on demand, index command providers and retire stale Python data.
  Save queue progress in small blocks between changes to the plan.
- Share inventory checks, batch previews, dependency indexes and icon requests. Load screenshots
  individually and encode images in-process.
- Limit retained queue errors, cache icons by file revision and render large snapshots in pages.

### Fixed

- Keep update selections when opening Settings. Show hidden packages in the plan and discard
  outdated previews. Return keyboard focus after closing a review.
- Preserve partial manager results, distinguish unavailable scans from empty lists and exclude
  outdated measurements from disk totals. Report one final result after retries.
- Refresh favorites and watched packages as inventories arrive. Reset inactive history filters.
- Recheck installations and update targets before applying queued changes. Match Homebrew previews
  to the commands that run and exclude reserved packages from batch selection.
- Finish command readers after timeouts, load migrated paths before probing tools and keep settings
  unchanged when a restore fails.
- Keep local package details out of automatic public lookups and portable snapshots. Check the
  original source before restoring Go tools or packages from a Homebrew tap.
- Keep successful inventories after failed checks, recover interrupted archive preparation and
  record managers and actions in command history.

## 0.2.0 — 2026-12-25

### Added

- Start on a dashboard with update counts, disk usage and recent activity for enabled ecosystems.
- Manage global developer tools across Python, JavaScript, Rust, Go and Dart. Check Android SDK
  components, manage mise runtimes and download Ollama models by name.
- Choose which managers appear in the sidebar, reorder them and configure local tool paths.
- Keep browsing while package changes run. Inspect the queue and follow command output in the bottom
  bar.
- Organize packages with tags, notes, shared favorites and release subscriptions.
- Create collections and snapshots, review restore plans and back up preferences to a private GitHub
  repository.
- Configure Touch ID or Mac password checks for sensitive operations. Retry access to external tool
  folders from Settings.

### Changed

- ToolAtlas is now OctoDeck. The first launch imports existing preferences, security rules and
  command history while preserving the original files.
- Use the new octopus icon and orange default accent. Existing accent choices are preserved.
- Compare installed app versions with Homebrew receipts. Review possible self-updates individually
  before starting a manual upgrade.

### Fixed

- Refresh open lists after background checks and invalidate stale package data after failed changes.
- Keep queued pip snapshots tied to the selected interpreter. Recheck Ollama model identity before
  updates and removals.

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
