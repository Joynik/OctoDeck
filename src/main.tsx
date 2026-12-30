import { invoke } from "@tauri-apps/api/core";
import {
    ArrowLeft,
    ArrowRight,
    ArrowUpDown,
    Check,
    ChevronDown,
    Download,
    ExternalLink,
    FolderOpen,
    History,
    Laptop,
    LayoutGrid,
    List,
    PanelLeft,
    PanelRight,
    RefreshCw,
    Search,
    Settings,
    SlidersHorizontal,
} from "lucide-react";
import * as React from "react";
import { useCallback, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

import { CatalogContext, categories, useCatalogMetadata } from "@/catalog";
import { InventoryBody, InventoryScroll } from "@/components/inventory-list";
import { Library, Watch } from "@/components/library";
import {
    ecosystem,
    ecosystemMembers,
    type Group,
    groupFor,
    type Manager,
    type ManagerOffer,
    ManagerRail,
    Managers,
    type ManagerStatus,
    membersFor,
    providerKey,
    sidebarKey,
    type View,
} from "@/components/managers";
import { LastOperation, QueueBar, useOperationQueue } from "@/components/operation-queue";
import { Side } from "@/components/side";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    BrewKind,
    FavoriteButton,
    InstalledShortcut,
    PackageTools,
    PinBadge,
} from "@/components/ui/package-tools";
import { PageHeader } from "@/components/ui/page-header";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UpdateEye } from "@/components/update-eye";
import { forgetInventory } from "@/global-inventory";
import { useIssue } from "@/issues";
import { tools } from "@/operation-types";
import { initialize, inventory, persisted, save, saved } from "@/preferences";
import { otherName } from "@/source-options";

import { useAppearance, usePreference } from "./appearance";
import { type Outcome, useBatch } from "./brew-batch";
import { usePackageDetails } from "./brew-details";
import { useDiscovery } from "./brew-discovery";
import { useBrewFilter } from "./brew-filter";
import { useBrewInventory } from "./brew-inventory";
import { useBrewNavigation } from "./brew-navigation";
import { feedKey, feedToken, installedVersion, key, type Package } from "./brew-package";
import { useBrewSources } from "./brew-sources";
import FilterPanel from "./components/brew-filters";
import type { FilterChange } from "./components/brew-filters";
import { BrewSidebar, pages } from "./components/brew-sidebar";
import { CaskComparison } from "./components/cask-comparison";
import Choice, { ToggleGroup } from "./components/choice";
import Dashboard, { useDashboardState } from "./components/dashboard";
import { Artwork, RowIcon, Source } from "./components/media";
import { TagFilter } from "./components/tag-filter";
import { KeyboardHint } from "./components/ui/keyboard-hint";
import { EmptyState, SelectionBar } from "./components/ui/selection";
import { BatchSummary, UpdateCheck } from "./components/update-selection";
import { diagnostic } from "./diagnostics";
import { labels, message } from "./i18n";
import { useManagerAccess } from "./manager-access";
import { usePanelLayout, usePanelWidths } from "./panel-layout";
import { canUpgrade } from "./update-policy";
import { useChecks } from "./use-checks";
import { useUpdatePolicy } from "./use-update-policy";

type Key = keyof typeof labels;
const Console = React.lazy(async () => ({
    default: (await import("./components/console")).Console,
}));

const CategoryGrid = React.lazy(() => import("./components/category-grid"));

const SettingsPage = React.lazy(() => import("./components/settings"));
const PackageActions = React.lazy(async () => ({
    default: (await import("./components/package-actions")).PackageActions,
}));
const notificationSpace = <span className="size-8" />;
const Notifications = React.lazy(async () => ({
    default: (await import("./components/notifications")).Notifications,
}));
const PackagePanels = React.lazy(async () => ({
    default: (await import("./components/package-panels")).PackagePanels,
}));
const ChangeLog = React.lazy(async () => ({
    default: (await import("./components/changes")).ChangeLog,
}));
const MacApps = React.lazy(() => import("./components/mac-apps"));
const News = React.lazy(async () => ({ default: (await import("./components/news")).News }));

const GlobalPackages = React.lazy(async () => ({
    default: (await import("./components/global")).GlobalPackages,
}));
const Operations = React.lazy(async () => ({
    default: (await import("./components/operations")).Operations,
}));
const Versions = React.lazy(async () => ({
    default: (await import("@/components/versions")).Versions,
}));
const pageSize = 60;
function App({
    ready,
    initial,
    snapshot,
    problem,
}: {
    ready: React.ReactNode;
    initial: ManagerStatus | null;
    snapshot: { time: number; rows: Package[] };
    problem: string;
}) {
    const {
        kind,
        setKind,
        page,
        setPage,
        selected,
        select,
        query,
        setQuery,
        source,
        setSource,
        groupFavorites,
        setGroupFavorites,
        group,
        setGroup,
        status,
        setStatus,
        panel,
        openPanel,
        period,
        setPeriod,
        sort,
        setSort,
        recentPeriod,
        setRecentPeriod,
        filterOpen,
        setFilterOpen,
        hideInstalled,
        setHideInstalled,
        tab,
        restore,
        descend,
        ascend,
        nested,
    } = useBrewNavigation();
    const appearance = useAppearance();
    const [override, changeMode] = useState<{ base: number; mode: number }>();
    const defaultMode = appearance.installMode;
    const installMode = override?.base === defaultMode ? override.mode : defaultMode;
    const chooseMode = useCallback(
        (next: number) => {
            changeMode({ base: defaultMode, mode: next });
            select("");
            setPage(0);
        },
        [select, setPage, defaultMode],
    );
    const { lang, managerLabels, managerIcons } = appearance;
    const {
        settings,
        showSettings,
        toggleSettings,
        availability,
        scanning,
        scan,
        enabled,
        chosenGroups,
        reorder,
        setEnabled,
        brewEnabled,
        manager,
        chooseManager,
    } = useManagerAccess(initial, lang);

    const [layout, setLayout] = usePreference("view", 2);
    const toggleLayout = useCallback(() => setLayout(1 - layout), [layout, setLayout]);

    const [screen, setScreen] = useState<
        "startup" | "dashboard" | "workspace" | "news" | "history" | "stars"
    >("startup");
    const dashboardState = useDashboardState();
    const dashboard = screen === "dashboard" || screen === "startup";
    const shared = dashboard || screen === "workspace" ? "" : screen;
    const previousScreen = React.useRef<"dashboard" | "workspace">("dashboard");
    React.useLayoutEffect(() => {
        if (!shared) {
            previousScreen.current = dashboard ? "dashboard" : "workspace";
        }
    }, [shared, dashboard]);
    const openWorkspace = useCallback(() => setScreen("workspace"), []);
    const { change: goToDashboardPage } = dashboardState;
    const recoverQueue = useCallback(() => {
        setScreen("dashboard");
        goToDashboardPage(5);
    }, [goToDashboardPage]);
    const openDashboard = useCallback(() => setScreen("dashboard"), []);
    const [view, setView] = useState<View>("installed");
    const siblings = useMemo(
        () =>
            ecosystemMembers(ecosystem(groupFor(manager)), enabled, availability).filter(
                (m) => m !== manager,
            ),
        [manager, enabled, availability],
    );
    const globalPage = manager !== "brew";
    const [python, setPython] = useState<string>();
    const [globalCounts, setGlobalCounts] = useState<Partial<Record<Manager, number>>>({});
    const reportUpdates = useCallback((provider: Manager, count: number) => {
        setGlobalCounts((prev) =>
            prev[provider] === count ? prev : { ...prev, [provider]: count },
        );
    }, []);
    const { selection, chooseVersion, closeVersion, preferenceFor, rememberSource } =
        useBrewSources();

    const macApps = !shared && !globalPage && pages[tab] === "macApps";
    const news = shared === "news";
    const [following, follow] = useState(() => saved("following"));
    const toggleFollow = useCallback(
        (repo: string) => {
            const next = following.includes(repo)
                ? following.filter((r) => r !== repo)
                : [...following, repo];
            save("following", next);
            follow(next);
        },
        [following],
    );
    const taps = pages[tab] === "taps";
    const changes = pages[tab] === "changes";
    const operational =
        !!shared || macApps || globalPage || changes || news || (tab >= 3 && tab < 10);
    const browsing = taps || (!macApps && !changes && !news && (tab === 2 || tab >= 10));
    const catalogFilter = browsing && tab !== 10 ? hideInstalled : undefined;
    const [favorites, saveFavorites] = useState(() => saved("favorites"));
    const { left, hideRight, setRight, drag, collapse, toggleDetails, widths } = usePanelLayout();

    const windowDays = [30, 90, 365][tab === 13 ? recentPeriod : period];

    const toggleSort = useCallback(() => setSort((v) => (v + 1) % 3), [setSort]);
    const flipFavorite = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const id = e.currentTarget.value;
            const next = favorites.includes(id)
                ? favorites.filter((k) => k !== id)
                : [...favorites, id];
            saveFavorites(next);
            save("favorites", next);
        },
        [favorites],
    );
    const toggleFilters = useCallback(() => setFilterOpen((open) => !open), [setFilterOpen]);

    const [baseBusy, setBusy] = useState<"loading" | "updating" | null>(
        brewEnabled ? "loading" : null,
    );
    const snapshotRows = React.useRef<Package[] | null>(null);
    const before = useCallback(
        async (guard: import("./queue").Guard, snapshotPython?: string) => {
            if (guard === "globalBatch") {
                await invoke("authorize_batch");
            }
            if (guard === "restore") {
                await invoke("authorize_restore");
            }
            if (!saved("autoSnapshot") || guard === "quarantine") {
                return;
            }
            const { automaticSnapshot, capture } = await import("./restore");
            const ids = enabled.flatMap((g) => membersFor(g, availability));
            if (snapshotPython && !ids.includes("pip")) {
                ids.push("pip");
            }
            const data = await capture(ids, snapshotRows.current, snapshotPython ?? python);
            if (data.available.size !== ids.length) {
                throw new Error(labels.partialTotals[lang]);
            }
            automaticSnapshot(data);
            await persisted();
        },
        [enabled, availability, python, lang],
    );
    const queue = useOperationQueue(!!baseBusy, before, lang);
    const { submit } = queue;
    const owner = baseBusy === "updating" ? "brew" : (queue.current?.manager ?? null);
    const busy = baseBusy ?? (owner ? "updating" : null);
    const writing = !!owner;
    const reserved = useMemo(
        () => new Set(queue.state.jobs.flatMap((job) => job.keys)),
        [queue.state.jobs],
    );
    const [revisions, revise] = useState<Partial<Record<Manager, number>>>({});
    const invalidateManager = useCallback(
        (m: Manager) => {
            revise((prev) => ({ ...prev, [m]: (prev[m] ?? 0) + 1 }));
            reportUpdates(m, 0);
        },
        [reportUpdates],
    );
    const queuedBrew = queue.current?.manager === "brew";
    const brewOccupied = !!baseBusy || queuedBrew;
    const t = (k: Key) => labels[k][lang];
    const badge = useCallback(
        (p: { cask: boolean }) => <BrewKind lang={lang} cask={p.cask} />,
        [lang],
    );
    const [picked, pick] = useState<string[]>([]);
    const [previousReservations, rememberReservations] = useState(reserved);
    if (previousReservations !== reserved) {
        rememberReservations(reserved);
        if (reserved.size && picked.some((id) => reserved.has(id))) {
            pick(picked.filter((id) => !reserved.has(id)));
        }
    }
    const [outcomes, report] = useState<Outcome[]>([]);
    const togglePackage = useCallback(
        (id: string) =>
            pick((items) => (items.includes(id) ? items.filter((v) => v !== id) : [...items, id])),
        [],
    );
    const clearPicked = useCallback(() => pick([]), []);
    const {
        lastCheck,
        stale,
        packages,
        releaseOnly,
        toggleReleaseOnly,
        applyTrust,
        changeRoot,
        tapRows,
        setTapRows,
        catalog,
        awaitingCatalog,
        error,
        setError,
        warning,

        load,
    } = useBrewInventory({
        snapshot,
        brewEnabled,
        needsCatalog: !globalPage && !settings && (browsing || pages[tab] === "adopt"),
        queuedBrew,
        baseBusy,
        setBusy,
        clearPicked,
    });
    const pathChanged = useCallback(
        (pathKey: string) => {
            if (pathKey === "python3") {
                forgetInventory("pip");
                setPython(undefined);
            }
            if (pathKey === "brew" || pathKey === "appdir") {
                changeRoot();
            }
            void scan();
        },
        [changeRoot, scan],
    );
    const providers = useMemo(
        () => enabled.flatMap((g) => membersFor(g, availability)),
        [enabled, availability],
    );
    useChecks(
        !!busy || settings || !!picked.length || queuedBrew,
        providers,
        load,
        catalog,
        reportUpdates,
        lang,
        python,
    );
    const blockRead = brewOccupied || stale;
    const blocked = !!busy || stale;
    const metadata = useCatalogMetadata(brewEnabled);
    const [installing, setInstalling] = useState("");
    const installManager = useCallback(
        (offer: ManagerOffer) => {
            submit({
                manager: "brew",
                keys: [providerKey(offer)],
                title: labels.install[lang] + " · " + offer.package,
                run: async () => {
                    setInstalling(offer.package);
                    let failure = "";
                    try {
                        await invoke("install_manager", {
                            manager: offer.manager,
                            confirmed: offer.command,
                            version: offer.version,
                        });
                        if (chosenGroups.length !== enabled.length) {
                            setEnabled(enabled);
                            save("enabledManagers", enabled);
                        }
                    } catch (e) {
                        failure = message(String(e) || "error", lang);
                    }
                    const detected = await scan();
                    if (!failure && detected && !detected.installed.includes(offer.manager)) {
                        failure = labels.managerNotLinked[lang];
                    }
                    setInstalling("");
                    if (brewEnabled) {
                        await load(catalog);
                    }
                    if (failure) {
                        throw new Error(failure);
                    }
                },
            });
        },
        [setEnabled, submit, lang, scan, brewEnabled, load, catalog, chosenGroups, enabled],
    );
    const installed = useMemo(() => packages.filter((p) => p.current), [packages]);
    React.useLayoutEffect(() => {
        snapshotRows.current = stale ? null : installed;
    }, [installed, stale]);
    const { updates, exclusions, toggleExclude: changeExclusion } = useUpdatePolicy(installed);
    const currentSource = useMemo(
        () => (source && packages.some((p) => p.tap === source) ? source : ""),
        [packages, source],
    );
    const changeGroup = useCallback(
        (i: number) => {
            setGroup(i);
            setPage(0);
        },
        [setGroup, setPage],
    );
    const toggleExclude = useCallback(
        (p: Package, mode?: "version" | "week") => {
            if (reserved.has(key(p))) {
                return;
            }
            changeExclusion(p, mode);
            pick((prev) => prev.filter((id) => id !== key(p)));
        },
        [reserved, changeExclusion],
    );
    const retryFailed = useCallback(() => {
        const failed = new Set(
            outcomes.filter((o) => o[2] !== null).map(([id, cask]) => String(cask) + ":" + id),
        );
        pick(packages.filter((p) => canUpgrade(p, exclusions) && failed.has(key(p))).map(key));
    }, [packages, outcomes, exclusions]);
    const [metric, setMetric] = useState(0);
    const growth = metric === 1 && tab === 12 && windowDays !== 365;
    const { feed, feedState, reloadFeed, installs } = useDiscovery(
        globalPage ? -1 : tab,
        windowDays,
        growth,
    );
    const { tagFilter, filtered, grouped, overview, totals, catalogCount } = useBrewFilter({
        globalPage,
        changes,
        news,
        tab,
        installed,
        updates,
        packages,
        favorites,
        feed,
        browsing,
        currentSource,
        group,
        installMode,
        status,
        exclusions,
        hideInstalled,
        kind,
        query,
        sort,
        groupFavorites,
        metadata,
    });
    const favoriteMode = useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            setGroupFavorites(event.currentTarget.value === "categories");
            changeGroup(0);
            select("");
        },
        [select, setGroupFavorites, changeGroup],
    );
    const brewUpdates = useMemo(
        () => (stale ? [] : updates.filter((p) => !preferenceFor(p))),
        [stale, updates, preferenceFor],
    );
    const eligible = useMemo(
        () =>
            tab === 1
                ? filtered.filter(
                      (p) => p.outdated && !p.pinned && !preferenceFor(p) && !reserved.has(key(p)),
                  )
                : [],
        [tab, filtered, preferenceFor, reserved],
    );
    const ids = useMemo(() => new Set(picked), [picked]);
    const chosen = useMemo(() => {
        if (!ids.size) {
            return [];
        }
        return updates.filter(
            (p) =>
                p.outdated &&
                !p.pinned &&
                ids.has(key(p)) &&
                !preferenceFor(p) &&
                !reserved.has(key(p)),
        );
    }, [ids, updates, preferenceFor, reserved]);
    const hiddenPicked = useMemo(() => {
        if (!chosen.length) {
            return 0;
        }
        const shown = new Set(filtered.map(key));
        return chosen.filter((p) => !shown.has(key(p))).length;
    }, [chosen, filtered]);
    const { chooseAll, upgradeSelected, lines } = useBatch(
        eligible,
        chosen,
        pick,
        stale,
        submit,
        t("upgradeSelected"),
        catalog,
        report,
        load,
    );
    React.useEffect(() => {
        if (!settings && !dashboard) {
            diagnostic("page", tab, Number(globalPage), Number(operational));
        }
    }, [settings, dashboard, tab, globalPage, operational]);
    React.useEffect(() => {
        if (!globalPage && !operational && !dashboard) {
            diagnostic("inventory", tab, installed.length, filtered.length);
        }
    }, [globalPage, operational, dashboard, tab, installed.length, filtered.length]);
    const last = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
    const index = Math.min(last, page);
    const rows = filtered.slice(index * pageSize, (index + 1) * pageSize);
    const row = taps
        ? packages.find((p) => key(p) === selected)
        : (rows.find((p) => key(p) === selected) ?? rows[0]);
    const { item, infoLoading, infoFailed } = usePackageDetails(
        row,
        !dashboard && !settings && !globalPage && !overview && !hideRight,
        brewOccupied,
    );
    const op = !item?.current ? "install" : canUpgrade(item, exclusions) ? "upgrade" : null;
    const execute = useCallback(
        (target: Package) => {
            if (
                stale ||
                reserved.has(key(target)) ||
                (target.current && !canUpgrade(target, exclusions))
            ) {
                return;
            }
            if (preferenceFor(target)) {
                if (!busy) {
                    chooseVersion(target, true);
                }
                return;
            }
            const install = !target.current;
            const reinstall = !install && target.cask && saved("caskReinstall") === 1;
            submit({
                manager: "brew",
                intents: [
                    {
                        op: install ? "install" : "upgrade",
                        id: target.id,
                        cask: target.cask,
                        current: target.current,
                        latest: target.latest,
                        source: target.tap,
                    },
                ],
                keys: [key(target)],
                title:
                    labels[install ? "install" : reinstall ? "reinstall" : "upgrade"][lang] +
                    " · " +
                    target.name,
                run: async () => {
                    let failure = "";
                    try {
                        await invoke("change", {
                            reinstall,
                            id: target.id,
                            cask: target.cask,
                            install,
                            expected: target.current,
                            latest: target.latest,
                        });
                    } catch (e) {
                        failure = String(e) || "error";
                    }
                    await load(catalog, failure);
                    if (failure) {
                        throw new Error(failure);
                    }
                },
            });
        },
        [
            stale,
            exclusions,
            reserved,
            preferenceFor,
            busy,
            chooseVersion,
            submit,
            lang,
            load,
            catalog,
        ],
    );
    const showApplication = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            if (!item?.path || !item.current || blockRead) {
                return;
            }
            void invoke("show_application", {
                id: item.id,
                reveal: e.currentTarget.value === "finder",
            }).catch((err) => setError(String(err)));
        },
        [item, blockRead, setError],
    );
    const openVersion = useCallback(
        () => item && chooseVersion(item, !!preferenceFor(item)),
        [item, chooseVersion, preferenceFor],
    );
    const finishVersion = useCallback(
        (failure: string) => load(browsing, failure),
        [browsing, load],
    );
    const primary = useCallback(() => item && execute(item), [execute, item]);
    const excludeSelected = useCallback(() => item && toggleExclude(item), [toggleExclude, item]);
    const [adoptionPath, setAdoptionPath] = useState("");
    const navigate = useCallback(
        (i: number, reset = false) => {
            setAdoptionPath("");
            restore(i, reset);
            openWorkspace();
            showSettings(false);
        },
        [openWorkspace, showSettings, restore],
    );
    const [managerTrail, setManagerTrail] = useState<{ manager: Manager; view: View }[]>([]);
    const switchManager = useCallback(
        (destination: Manager, next: View, trail: typeof managerTrail = []) => {
            setManagerTrail(trail);
            openWorkspace();
            showSettings(false);
            chooseManager(destination);
            setView(next);
            if (destination === "brew") {
                navigate(next === "updates" ? 1 : 0);
            }
        },
        [openWorkspace, chooseManager, showSettings, navigate],
    );
    const followManager = useCallback(
        (destination: Manager, next: View) => {
            switchManager(destination, next, [...managerTrail.slice(-31), { manager, view }]);
        },
        [manager, view, managerTrail, switchManager],
    );
    const previousManager = useCallback(() => {
        const previous = managerTrail.at(-1);
        if (previous) {
            switchManager(previous.manager, previous.view, managerTrail.slice(0, -1));
        }
    }, [managerTrail, switchManager]);
    const changeManagers = useCallback(
        (next: Group[]) => {
            if (!next.length || writing || (busy && next.includes("brew") !== brewEnabled)) {
                return;
            }
            setEnabled(next);
            save("enabledManagers", next);
            if (!next.includes(groupFor(manager))) {
                setManagerTrail([]);
                chooseManager(membersFor(next[0], availability)[0]);
                setView("installed");
                if (next[0] === "brew") {
                    navigate(0);
                    showSettings(true);
                }
            }
            if (!brewEnabled && next.includes("brew")) {
                setBusy("loading");
            }
        },
        [
            chooseManager,
            setEnabled,
            showSettings,
            busy,
            writing,
            manager,
            brewEnabled,
            navigate,
            availability,
        ],
    );
    const changePage = useCallback(
        (i: number) => {
            setPage(i);
            select("");
        },
        [select, setPage],
    );
    const refreshRestored = useCallback(
        async (m: Manager) => {
            if (m === "brew") {
                await load(catalog);
            } else {
                invalidateManager(m);
            }
        },
        [load, catalog, invalidateManager],
    );
    const clearTags = tagFilter.change;
    const resetFilters = useCallback(() => {
        restore(tab, true);
        clearTags(0);
        chooseMode(0);
    }, [restore, tab, clearTags, chooseMode]);
    const adoptApps = useCallback(
        (path: string) => {
            chooseManager("brew");
            descend(pages.indexOf("adopt"));
            setAdoptionPath(path);
        },
        [chooseManager, descend],
    );
    const libraryIds = useMemo(
        () => enabled.flatMap((g) => membersFor(g, availability)),
        [enabled, availability],
    );
    const back = useCallback(() => {
        if (grouped && !overview) {
            changeGroup(0);
            setQuery("");
            select("");
            return;
        }
        const previous = ascend();
        if (previous?.tab === 0) {
            clearTags(previous.tag, "0");
            changeMode({ base: defaultMode, mode: previous.mode });
        }
    }, [grouped, overview, changeGroup, setQuery, select, ascend, clearTags, defaultMode]);
    const openShelf = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => descend(Number(e.currentTarget.value)),
        [descend],
    );
    const switchTab = useCallback(
        function (e: React.MouseEvent<HTMLButtonElement>) {
            const next = Number(e.currentTarget.value);
            if (next === tab && grouped && !overview) {
                back();
            } else {
                navigate(next);
            }
        },
        [navigate, tab, grouped, overview, back],
    );
    const [manualRefresh, refreshing] = useState(false);
    const refresh = useCallback(
        function () {
            reloadFeed((v) => v + 1);
            refreshing(true);
            void load(browsing).finally(() => refreshing(false));
        },
        [load, browsing, reloadFeed],
    );
    const search = useCallback(
        function (e: React.ChangeEvent<HTMLInputElement>) {
            setQuery(e.target.value);
            changePage(0);
        },
        [setQuery, changePage],
    );
    const filter = useCallback(
        function (event: React.MouseEvent<HTMLButtonElement>) {
            setKind(Number(event.currentTarget.value));
            changePage(0);
        },
        [setKind, changePage],
    );
    const bootstrap = useCallback(
        function () {
            void invoke("bootstrap").catch((e) => setError(String(e)));
        },
        [setError],
    );
    const chooseRow = useCallback(
        (e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => {
            if (
                !(e.target instanceof Element) ||
                !e.currentTarget.contains(e.target) ||
                (e.target !== e.currentTarget &&
                    e.target.closest("button,[role=menu], [role=dialog]"))
            ) {
                return;
            }
            select(e.currentTarget.dataset.id ?? "");
            openPanel(0);
            setRight(0);
        },
        [openPanel, select, setRight],
    );
    const handleKey = useCallback(
        (e: React.KeyboardEvent<HTMLElement>) => {
            if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                chooseRow(e);
            }
        },
        [chooseRow],
    );
    const chooseCategory = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => changeGroup(+e.currentTarget.value),
        [changeGroup],
    );
    const previous = useCallback(
        function () {
            changePage(index - 1);
        },
        [changePage, index],
    );
    const next = useCallback(
        function () {
            changePage(index + 1);
        },
        [changePage, index],
    );
    const changeFilter = useCallback(
        (change: FilterChange) => {
            if ("source" in change) {
                setSource(change.source);
            } else if ("status" in change) {
                setStatus(change.status);
            } else if ("group" in change) {
                setGroup(change.group);
            } else {
                setHideInstalled(change.hideInstalled);
                select("");
            }
            setPage(0);
        },
        [setSource, setStatus, setGroup, setHideInstalled, setPage, select],
    );
    const choices = useMemo(
        () => ({
            kinds: [labels.allKinds[lang], labels.formula[lang], labels.cask[lang]],
        }),
        [lang],
    );
    const kindTabs = (
        <ToggleGroup className="tabs package-kinds" label={t("kind")}>
            {choices.kinds.map((name, i) => (
                <Button
                    key={name}
                    variant="ghost"
                    value={i}
                    aria-pressed={kind === i}
                    onClick={filter}
                >
                    {name}
                </Button>
            ))}
        </ToggleGroup>
    );
    const counts = useMemo(
        () => [
            installed.length,
            updates.length,
            catalog ? catalogCount : null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            favorites.length,
            null,
            null,
            null,
            following.length,
        ],
        [
            installed.length,
            updates.length,
            catalog,
            catalogCount,
            favorites.length,
            following.length,
        ],
    );
    const visit = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const id = e.currentTarget.dataset.id;
            const position = installed.findIndex((p) => key(p) === id);
            if (position < 0 || !id) {
                return;
            }
            clearTags(0, "0");
            descend(0, tagFilter.index, installMode);
            changeMode({ base: defaultMode, mode: 0 });
            setPage(Math.floor(position / pageSize));
            select(id);
            requestAnimationFrame(() => {
                const list = document.querySelector<HTMLElement>(".scroll");
                const selectedRow = list?.querySelector('[data-state="selected"]');
                if (selectedRow) {
                    selectedRow.scrollIntoView?.({ block: "nearest" });
                } else if (list) {
                    const height = list
                        .querySelector("tbody tr[data-id]")
                        ?.getBoundingClientRect().height;
                    if (height) {
                        list.scrollTop = (position % pageSize) * height;
                    }
                }
                document.querySelector("aside")?.scrollTo?.(0, 0);
            });
        },
        [select, setPage, installed, descend, tagFilter.index, installMode, defaultMode, clearTags],
    );
    const showInstalled = useCallback(() => navigate(0), [navigate]);
    const goUpdates = useCallback(() => navigate(1), [navigate]);
    const title = pages[tab];
    const { hidden, toggleSection } = appearance;
    const changeSection = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const sectionName = e.currentTarget.value;
            if (sectionName === title || (sectionName === "macApps" && title === "adopt")) {
                restore(0);
            }
            if (sectionName === sidebarKey(groupFor(manager), view)) {
                setView("installed");
            }
            toggleSection(sectionName);
        },
        [toggleSection, title, restore, view, manager],
    );
    const toggleHistory = useCallback(
        () => setScreen((current) => (current === "history" ? previousScreen.current : "history")),
        [],
    );
    const openNews = useCallback(() => setScreen("news"), []);
    const openStars = useCallback(() => setScreen("stars"), []);
    const [, refreshStars] = React.useReducer((n) => n + 1, 0);
    const removeStar = useCallback(
        (id: string) => {
            if (id.startsWith("brew:")) {
                const remaining = favorites.filter((k) => k !== id.slice(5));
                save("favorites", remaining);
                saveFavorites(remaining);
            } else {
                save(
                    "globalFavorites",
                    saved("globalFavorites").filter((k) => k !== id),
                );
                refreshStars();
            }
        },
        [favorites],
    );
    useIssue(
        "OctoDeck",
        problem.includes("settings.previous.json")
            ? t("backupReadOnly")
            : problem
              ? t("configError") + " · ~/.config/octodeck/settings.json"
              : "",
    );
    useIssue("Homebrew · " + t("catalog"), feedState === "error" ? t("offlineFeed") : "");
    useIssue(
        "Homebrew · " + t("updates"),
        outcomes
            .filter((o) => o[2] !== null)
            .map(([id, , reason]) => id + " · " + message(reason ?? "", lang))
            .join("\n"),
    );

    const star = (p: Package) => (
        <FavoriteButton
            active={favorites.includes(key(p))}
            value={key(p)}
            onClick={flipFavorite}
            lang={lang}
        />
    );
    const menu = (p: Package, placement: "primary" | "shortcuts" | "menu" = "menu") => (
        <React.Suspense fallback={null}>
            <PackageActions
                key={placement + ":" + key(p) + ":" + p.current + ":" + p.latest}
                placement={placement}
                item={p}
                installed={installed}
                lang={lang}
                busy={blocked}
                canSubmit={!stale && !reserved.has(key(p))}
                submit={submit}
                setBusy={setBusy}
                load={load}
                catalog={catalog}
                execute={execute}
                choose={chooseVersion}
                toggleExclude={toggleExclude}
                excluded={exclusions.has(key(p))}
            />
        </React.Suspense>
    );
    const summary = (p: Package) => (
        <div className="pkg">
            {tab === 1 && (
                <UpdateCheck
                    item={p}
                    disabled={!p.outdated || reserved.has(key(p)) || !!preferenceFor(p)}
                    checked={
                        p.outdated &&
                        !p.pinned &&
                        !reserved.has(key(p)) &&
                        !preferenceFor(p) &&
                        ids.has(key(p))
                    }
                    toggle={togglePackage}
                />
            )}
            <RowIcon key={p.path} item={p} />
            <div className="identity">
                <div>
                    <b title={p.name}>{p.name}</b>
                    {badge(p)}
                    <Source item={p} lang={lang} />
                    {p.current && <UpdateEye excluded={exclusions.has(key(p))} lang={lang} />}
                    {!p.cask && p.linked === false && otherName(p.id, preferenceFor(p)) && (
                        <span className="tag" title={preferenceFor(p)}>
                            {t("unlinked")}
                        </span>
                    )}
                    {p.lifecycle && (
                        <span className="tag caution" title={p.reason ?? t(p.lifecycle)}>
                            {t(p.lifecycle)}
                        </span>
                    )}
                    {p.dependency && <small title={t("dependency")}>↳</small>}
                    <PinBadge manager="brew" item={p} lang={lang} />
                </div>
                {p.possible_update ? (
                    <small className="caution" title={t("possibleHint")}>
                        {t("possibleUpdate")}
                    </small>
                ) : (
                    <small title={p.description}>{p.description || p.id}</small>
                )}
            </div>
        </div>
    );
    const version = (p: Package) => (
        <div
            className="version"
            title={[installedVersion(p), p.latest].filter(Boolean).join(" → ")}
        >
            {tab === 12 ? (
                growth ? (
                    Number(feed[feedKey(p)]).toLocaleString(undefined, {
                        signDisplay: "exceptZero",
                    }) + "%"
                ) : (
                    Number(feed[feedKey(p)]).toLocaleString()
                )
            ) : tab === 13 ? (
                <div className="recent-count">
                    <span>{feed[feedKey(p)]?.slice(0, 10)}</span>
                    <small
                        title={
                            t(growth ? "velocity" : "installs") +
                            " · " +
                            windowDays +
                            " " +
                            t("days")
                        }
                    >
                        <Download />
                        {installs?.[feedToken(p)] !== undefined
                            ? Number(installs[feedToken(p)]).toLocaleString()
                            : "—"}
                    </small>
                </div>
            ) : (
                <>
                    <span>{installedVersion(p) || p.latest}</span>
                    {p.outdated && (
                        <strong>
                            <ArrowRight />
                            <span>{p.latest || t("outdated")}</span>
                        </strong>
                    )}
                </>
            )}
            {browsing && p.current && (
                <span title={t("installed")}>
                    <Check className="good" />
                </span>
            )}
        </div>
    );
    const actions = (p: Package) => (
        <div className="row-actions">
            {star(p)}
            {menu(p)}
        </div>
    );
    const side =
        !hideRight && shared !== "stars" && (!!shared || globalPage || (!changes && !overview));
    const revealSide = useCallback(() => setRight(0), [setRight]);
    const inspectTap = useCallback(
        (id: string) => {
            select(id);
            openPanel(0);
            setRight(0);
        },
        [openPanel, select, setRight],
    );

    const variableWidths = usePanelWidths(left, side, widths);
    const changePeriod = useCallback(
        (i: number) => {
            if (tab === 13) {
                setRecentPeriod(i);
            } else {
                setPeriod(i);
            }
            changePage(0);
        },
        [setPeriod, setRecentPeriod, tab, changePage],
    );
    const metrics = useMemo(() => [labels.installs[lang], labels.velocity[lang]], [lang]);
    const periods = useMemo(() => [30, 90, 365].map((n) => n + " " + labels.days[lang]), [lang]);
    return (
        <CatalogContext.Provider value={metadata}>
            <KeyboardHint />
            <div className={left ? "shell collapsed" : "shell"} style={variableWidths}>
                <header>
                    <strong>
                        <img alt="" src={new URL("../assets/octodeck.png", import.meta.url).href} />
                        OctoDeck
                    </strong>
                    <div className="grow" />
                    <React.Suspense fallback={settings ? null : notificationSpace}>
                        <Notifications
                            issuesOnly={settings}
                            lang={lang}
                            warning={warning}
                            error={error}
                            busy={!!busy}
                            updates={settings || globalPage ? undefined : updates.length}
                            goUpdates={goUpdates}
                            setBusy={setBusy}
                            refresh={applyTrust}
                        />
                    </React.Suspense>
                    {!!queue.recovery.length && !settings && (
                        <Button variant="outline" size="sm" onClick={recoverQueue}>
                            {t("resumeQueue")} · {queue.recovery.length}
                        </Button>
                    )}
                    <QueueBar queue={queue} lang={lang} hidden={settings} />
                    {!settings && !dashboard && !operational && (
                        <Button
                            size="icon"
                            variant="ghost"
                            disabled={!!busy}
                            onClick={refresh}
                            title={t("refresh")}
                            aria-label={t("refresh")}
                        >
                            <RefreshCw className={manualRefresh ? "animate-spin" : ""} />
                        </Button>
                    )}
                    {settings ? (
                        <Button
                            variant="outline"
                            disabled={!enabled.length}
                            onClick={toggleSettings}
                        >
                            <ArrowLeft data-icon="inline-start" />
                            {t("back")}
                        </Button>
                    ) : (
                        <>
                            <Button
                                variant="ghost"
                                size="icon"
                                title={t("settings")}
                                aria-label={t("settings")}
                                onClick={toggleSettings}
                            >
                                <Settings />
                            </Button>
                            {!dashboard &&
                                shared !== "stars" &&
                                (!!shared || globalPage || (!changes && !overview)) && (
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        onClick={toggleDetails}
                                        aria-label={t("details")}
                                        title={t("details")}
                                    >
                                        <PanelRight />
                                    </Button>
                                )}
                        </>
                    )}
                </header>
                <ManagerRail
                    shared={shared}
                    openNews={openNews}
                    openStars={openStars}
                    openDashboard={openDashboard}
                    toggleHistory={toggleHistory}
                    dashboard={dashboard}
                    hidden={settings}
                    status={availability}
                    enabled={enabled}
                    showLabels={!managerLabels}
                    brewCount={updates.length}
                    lang={lang}
                    manager={manager}
                    choose={switchManager}
                    active={owner}
                    original={!managerIcons}
                    counts={globalCounts}
                />
                {settings && (
                    <main className="settings">
                        <React.Suspense fallback={t("loading")}>
                            {ready}
                            <SettingsPage
                                chooseVersion={chooseVersion}
                                libraryIds={libraryIds}
                                installed={stale ? null : installed}
                                submit={submit}
                                refreshRestored={refreshRestored}
                                reorder={reorder}
                                appearance={appearance}
                                changeSection={changeSection}
                                reserved={reserved}
                                writing={writing}
                                python={python}
                                install={installManager}
                                installing={installing}
                                status={availability}
                                pathChanged={pathChanged}
                                refresh={scan}
                                scanning={scanning}
                                enabled={enabled}
                                change={changeManagers}

                                original={!managerIcons}
                                busy={!!busy}
                            />
                        </React.Suspense>
                    </main>
                )}
                {selection && (
                    <React.Suspense fallback={null}>
                        <Versions
                            item={selection.item}
                            source={selection.source}
                            preferred={preferenceFor(selection.item)}
                            lang={lang}
                            remember={rememberSource}
                            close={closeVersion}
                            finish={finishVersion}
                            setBusy={setBusy}
                        />
                    </React.Suspense>
                )}
                {dashboard && !settings && (
                    <React.Suspense fallback={t("loading")}>
                        {ready}
                        <Dashboard
                            navigation={dashboardState}
                            submit={submit}
                            reserved={reserved}
                            refresh={refreshRestored}
                            recovery={queue.recovery}
                            discard={queue.discard}
                            results={queue.state.results}
                            brewUpdates={brewUpdates}
                            stale={stale}
                            lastCheck={lastCheck}
                            lang={lang}
                            enabled={enabled}
                            status={availability}
                            installed={installed}
                            updateCount={updates.length}
                            report={reportUpdates}
                            busy={!!busy}
                            showHistory={toggleHistory}
                            original={!managerIcons}
                            python={python}
                        />
                    </React.Suspense>
                )}
                {screen !== "startup" && (
                    <main
                        hidden={settings || dashboard}
                        data-shared={shared}
                        className={operational ? "tool-page" : undefined}
                    >
                        {!shared && (
                            <>
                                <Button
                                    size="icon"
                                    variant="outline"
                                    className="divider-toggle"
                                    onClick={collapse}
                                    aria-label={t("navigation")}
                                    title={t("navigation")}
                                >
                                    <PanelLeft />
                                </Button>
                                <nav>
                                    {!left && (
                                        <div className="grip" data-side="0" onPointerDown={drag} />
                                    )}
                                    <Managers
                                        hidden={hidden}
                                        enabled={enabled}
                                        status={availability}
                                        lang={lang}
                                        manager={manager}
                                        choose={switchManager}
                                        counts={globalCounts}
                                        view={view}
                                    />
                                    {!globalPage && (
                                        <BrewSidebar
                                            hidden={hidden}
                                            lang={lang}
                                            tab={tab}
                                            counts={counts}
                                            switchTab={switchTab}
                                        />
                                    )}
                                    <footer>
                                        <Laptop />
                                        <span>{t("thisMac")} · arm64</span>
                                    </footer>
                                </nav>
                            </>
                        )}
                        <React.Suspense fallback={t("loading")}>
                            {macApps ? (
                                <MacApps
                                    adopt={
                                        brewEnabled && !hidden.includes("adopt")
                                            ? adoptApps
                                            : undefined
                                    }
                                    lang={lang}
                                    installed={installed}
                                    side={side}
                                    drag={drag}
                                    reveal={revealSide}
                                />
                            ) : shared === "stars" ? (
                                <Library
                                    packages={packages}
                                    lang={lang}
                                    remove={removeStar}
                                    python={python}
                                />
                            ) : !shared && globalPage ? (
                                <GlobalPackages
                                    siblings={siblings}
                                    visit={followManager}
                                    back={managerTrail.length ? previousManager : undefined}
                                    interpreter={python}
                                    key={
                                        manager +
                                        view +
                                        (manager === "ollama" ? String(availability.running) : "") +
                                        (manager === "pip" ? (python ?? "") : "")
                                    }
                                    python={manager === "pip" ? python : undefined}
                                    selectPython={setPython}
                                    original={!managerIcons}
                                    reportUpdates={reportUpdates}
                                    following={following}
                                    toggle={toggleFollow}
                                    manager={manager}
                                    view={view}
                                    lang={lang}
                                    side={side}
                                    reveal={revealSide}
                                    drag={drag}
                                    submit={submit}
                                    reserved={reserved}
                                    activeKeys={queue.current?.keys}
                                    invalidateManager={invalidateManager}
                                    revision={revisions[manager] ?? 0}
                                />
                            ) : !shared && !globalPage && changes ? (
                                <ChangeLog
                                    back={nested ? back : undefined}
                                    kind={kind}
                                    lang={lang}
                                    badge={badge}
                                >
                                    {kindTabs}
                                </ChangeLog>
                            ) : news ? (
                                <News
                                    python={python}
                                    lang={lang}
                                    following={following}
                                    toggle={toggleFollow}
                                    packages={packages}
                                    side={side}
                                    drag={drag}
                                    reveal={revealSide}
                                />
                            ) : operational ? (
                                <Operations
                                    back={!shared && nested ? back : undefined}
                                    adoptionPath={adoptionPath}
                                    before={before}
                                    key={shared || title}

                                    side={side && (!!shared || !taps || !item)}
                                    drag={drag}
                                    reveal={revealSide}
                                    inspect={inspectTap}
                                    selected={selected}
                                    page={shared ? "history" : tools[tab - 3]}
                                    lang={lang}
                                    busy={
                                        !globalPage &&
                                        !shared &&
                                        (!!busy || (awaitingCatalog && !(stale && error)))
                                    }
                                    setBusy={setBusy}
                                    refresh={load}
                                    taps={tapRows}
                                    setTaps={setTapRows}
                                    applyTrust={applyTrust}
                                    packages={packages}
                                />
                            ) : (
                                <>
                                    <section>
                                        <PageHeader
                                            back={
                                                (grouped && !overview) || nested ? back : undefined
                                            }
                                            backLabel={t("back")}
                                            activity={
                                                (baseBusy === "loading" && !owner) ||
                                                feedState === "loading"
                                                    ? t("loading")
                                                    : ""
                                            }
                                            title={
                                                t(title) +
                                                (grouped && group
                                                    ? " / " + t(categories[group])
                                                    : "")
                                            }
                                            count={filtered.length}
                                        >
                                            {tab === 10 && (
                                                <ToggleGroup
                                                    className="tabs package-kinds"
                                                    label={t("favorites")}
                                                >
                                                    <Button
                                                        variant="ghost"
                                                        value="list"
                                                        aria-pressed={!groupFavorites}
                                                        onClick={favoriteMode}
                                                    >
                                                        <List />
                                                        {t("allFavorites")}
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        value="categories"
                                                        aria-pressed={groupFavorites}
                                                        onClick={favoriteMode}
                                                    >
                                                        {groupFavorites && group ? (
                                                            <ArrowLeft />
                                                        ) : (
                                                            <LayoutGrid />
                                                        )}
                                                        {t("byCategory")}
                                                    </Button>
                                                </ToggleGroup>
                                            )}
                                            {tab === 12 && windowDays !== 365 && (
                                                <Choice
                                                    label={t("velocityHint")}
                                                    options={metrics}
                                                    value={metric}
                                                    change={setMetric}
                                                />
                                            )}
                                            {(tab === 12 || tab === 13) && (
                                                <Choice
                                                    label={t("period")}
                                                    value={tab === 13 ? recentPeriod : period}
                                                    change={changePeriod}
                                                    options={periods}
                                                />
                                            )}
                                        </PageHeader>
                                        <div className="bar">
                                            <div className="search">
                                                <Search />
                                                <Input
                                                    type="search"
                                                    value={query}
                                                    aria-label={t("search")}
                                                    placeholder={t("search")}
                                                    onChange={search}
                                                />
                                            </div>
                                            <TagFilter filter={tagFilter} lang={lang} />
                                            <Button
                                                variant={filterOpen ? "secondary" : "outline"}
                                                onClick={toggleFilters}
                                            >
                                                <SlidersHorizontal />
                                                {t("filters")}
                                                {currentSource || group || status || catalogFilter
                                                    ? " •"
                                                    : ""}
                                            </Button>
                                            <Button
                                                size="icon"
                                                variant={sort ? "secondary" : "ghost"}
                                                title={
                                                    sort === 2
                                                        ? "Z → A"
                                                        : sort
                                                          ? "A → Z"
                                                          : t("name")
                                                }
                                                onClick={toggleSort}
                                            >
                                                <ArrowUpDown />
                                            </Button>
                                            {!overview && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={toggleLayout}
                                                    title={t(layout ? "showList" : "showCards")}
                                                    aria-label={t(
                                                        layout ? "showList" : "showCards",
                                                    )}
                                                >
                                                    {layout ? <List /> : <LayoutGrid />}
                                                </Button>
                                            )}
                                        </div>
                                        {filterOpen && (
                                            <FilterPanel
                                                installMode={tab === 0 ? installMode : undefined}
                                                setInstallMode={chooseMode}
                                                lang={lang}
                                                packages={packages}
                                                currentSource={currentSource}
                                                group={group}
                                                status={status}
                                                hideInstalled={catalogFilter}
                                                change={changeFilter}
                                            />
                                        )}
                                        {tab === 1 && (
                                            <>
                                                {!!updates.length && (
                                                    <SelectionBar
                                                        lang={lang}
                                                        count={chosen.length}
                                                        hidden={hiddenPicked}
                                                        clear={clearPicked}
                                                        review={upgradeSelected}
                                                        disabled={
                                                            stale ||
                                                            !lines ||
                                                            chosen.some((p) => reserved.has(key(p)))
                                                        }
                                                        action={t("upgradeSelected")}
                                                    >
                                                        <Button
                                                            size="sm"
                                                            variant="outline"
                                                            disabled={!eligible.length}
                                                            onClick={chooseAll}
                                                        >
                                                            {t("pickAll")} · {eligible.length}
                                                        </Button>
                                                    </SelectionBar>
                                                )}
                                                <BatchSummary
                                                    lines={lines}
                                                    chosen={chosen}
                                                    outcomes={outcomes}
                                                    lang={lang}
                                                />
                                            </>
                                        )}
                                        {tab === 1 && outcomes.some((o) => o[2] !== null) && (
                                            <Button
                                                disabled={blocked}
                                                variant="outline"
                                                onClick={retryFailed}
                                            >
                                                {t("retryFailed")}
                                            </Button>
                                        )}
                                        {tab !== 13 && kindTabs}

                                        {error === "missing" && (
                                            <div>
                                                <h2>{t("missing")}</h2>
                                                <p>{t("terminal")}</p>
                                                <Button onClick={bootstrap}>{t("setup")}</Button>
                                            </div>
                                        )}
                                        {!brewOccupied &&
                                            !error &&
                                            feedState !== "loading" &&
                                            !rows.length &&
                                            !overview && (
                                                <EmptyState
                                                    reset={
                                                        query ||
                                                        kind ||
                                                        status ||
                                                        source ||
                                                        group ||
                                                        tagFilter.index ||
                                                        catalogFilter ||
                                                        (tab === 0 && installMode)
                                                            ? resetFilters
                                                            : undefined
                                                    }
                                                    label={t("resetFilters")}
                                                >
                                                    {t(
                                                        tab === 1 && !stale && !updates.length
                                                            ? "fresh"
                                                            : "empty",
                                                    )}
                                                </EmptyState>
                                            )}
                                        <InventoryScroll
                                            ready={overview || rows.length > 0}
                                            route={"brew:" + tab}
                                            filter={JSON.stringify([
                                                index,
                                                tagFilter.index,
                                                query,
                                                kind,
                                                source,
                                                installMode,
                                                status,
                                                group,
                                                sort,
                                                hideInstalled,
                                                layout,
                                                overview,
                                            ])}
                                            key={tab}
                                        >
                                            {overview ? (
                                                <React.Suspense fallback={t("loading")}>
                                                    <CategoryGrid
                                                        visit={openShelf}
                                                        hidden={hidden}
                                                        lang={lang}
                                                        totals={totals}
                                                        kind={kind}
                                                        tab={tab}
                                                        chooseCategory={chooseCategory}
                                                    />
                                                </React.Suspense>
                                            ) : (
                                                rows.length > 0 &&
                                                (layout === 0 ? (
                                                    <Table className="inventory">
                                                        <TableHeader>
                                                            <TableRow>
                                                                <TableHead>{t("name")}</TableHead>
                                                                <TableHead>
                                                                    {t(
                                                                        tab === 12
                                                                            ? "installs"
                                                                            : tab === 13
                                                                              ? "added"
                                                                              : "version",
                                                                    )}
                                                                    {tab === 13 && (
                                                                        <small className="block">
                                                                            {t(
                                                                                growth
                                                                                    ? "velocity"
                                                                                    : "installs",
                                                                            ) +
                                                                                " · " +
                                                                                windowDays +
                                                                                " " +
                                                                                t("days")}
                                                                        </small>
                                                                    )}
                                                                </TableHead>
                                                                <TableHead
                                                                    aria-label={t("actions")}
                                                                />
                                                            </TableRow>
                                                        </TableHeader>
                                                        <InventoryBody items={rows}>
                                                            {(p) => (
                                                                <TableRow
                                                                    key={key(p)}
                                                                    data-state={
                                                                        row === p && side
                                                                            ? "selected"
                                                                            : undefined
                                                                    }
                                                                    tabIndex={0}
                                                                    onKeyDown={handleKey}
                                                                    data-id={key(p)}
                                                                    onClick={chooseRow}
                                                                >
                                                                    <TableCell>
                                                                        {summary(p)}
                                                                    </TableCell>
                                                                    <TableCell>
                                                                        {version(p)}
                                                                    </TableCell>
                                                                    <TableCell>
                                                                        {actions(p)}
                                                                    </TableCell>
                                                                </TableRow>
                                                            )}
                                                        </InventoryBody>
                                                    </Table>
                                                ) : (
                                                    <div className="cards">
                                                        {rows.map((p) => (
                                                            <div
                                                                key={key(p)}
                                                                className="card-entry"

                                                                data-state={
                                                                    row === p && side
                                                                        ? "selected"
                                                                        : undefined
                                                                }
                                                            >
                                                                <Button
                                                                    className="card-target"
                                                                    variant="ghost"
                                                                    aria-label={p.name}
                                                                    data-id={key(p)}
                                                                    onClick={chooseRow}
                                                                />
                                                                {summary(p)}
                                                                {version(p)}
                                                                {actions(p)}
                                                            </div>
                                                        ))}
                                                    </div>
                                                ))
                                            )}
                                        </InventoryScroll>
                                        {!overview && last === 0 && !!lastCheck && (
                                            <footer>
                                                {t("lastCheck")} ·{" "}
                                                {new Date(lastCheck).toLocaleTimeString()}
                                            </footer>
                                        )}
                                        {!overview && last > 0 && (
                                            <footer>
                                                <Button
                                                    variant="outline"
                                                    disabled={!index}
                                                    onClick={previous}
                                                >
                                                    {t("prev")}
                                                </Button>
                                                {index + 1} / {last + 1} · {filtered.length}
                                                <Button
                                                    variant="outline"
                                                    disabled={index === last}
                                                    onClick={next}
                                                >
                                                    {t("next")}
                                                </Button>
                                            </footer>
                                        )}
                                    </section>
                                </>
                            )}
                        </React.Suspense>
                        {!shared && !globalPage && side && (!operational || (taps && item)) && (
                            <Side
                                drag={drag}
                                label={t("details")}
                                activity={
                                    item && queue.current?.keys.includes(key(item))
                                        ? t("updating")
                                        : infoLoading
                                          ? t("loading")
                                          : undefined
                                }
                            >
                                {item ? (
                                    <div className="inspector" key={key(item)}>
                                        <React.Suspense fallback={null}>
                                            <div className="hero">
                                                <Artwork
                                                    key={key(item)}
                                                    item={item}
                                                    label={t("screenshot")}
                                                />
                                                <div className="identity">
                                                    <h2 title={item.name}>{item.name}</h2>
                                                    <span className="package-badges">
                                                        {badge(item)}{" "}
                                                        <PinBadge
                                                            manager="brew"
                                                            item={item}
                                                            lang={lang}
                                                        />
                                                        <Source item={item} lang={lang} />
                                                        {item.current && (
                                                            <UpdateEye
                                                                excluded={exclusions.has(key(item))}
                                                                lang={lang}
                                                            />
                                                        )}
                                                    </span>
                                                </div>
                                            </div>
                                        </React.Suspense>
                                        <p>
                                            {infoLoading
                                                ? t("loading")
                                                : infoFailed
                                                  ? t("retry")
                                                  : item.description}
                                        </p>
                                        {item.cask && item.current && (
                                            <CaskComparison
                                                item={item}
                                                lang={lang}
                                                releaseOnly={releaseOnly.has(key(item))}
                                                toggle={toggleReleaseOnly}
                                            />
                                        )}
                                        <div className={op ? "install-block" : undefined}>
                                            {item.latest &&
                                                !item.possible_update &&
                                                !item.ignoredBuildUpdate &&
                                                (!item.current || item.latest !== item.current) && (
                                                    <div className="target-version">
                                                        <small>
                                                            {t(
                                                                op && !preferenceFor(item)
                                                                    ? "targetVersion"
                                                                    : item.app_version
                                                                      ? "catalogVersion"
                                                                      : "latest",
                                                            )}
                                                        </small>
                                                        {op &&
                                                        !item.pinned &&
                                                        !preferenceFor(item) ? (
                                                            <Button
                                                                variant="outline"
                                                                className="version-pick"
                                                                onClick={openVersion}
                                                                disabled={
                                                                    blocked ||
                                                                    infoLoading ||
                                                                    infoFailed
                                                                }
                                                                aria-label={t("selectVersion")}
                                                            >
                                                                <b>{item.latest}</b>
                                                                <ChevronDown />
                                                            </Button>
                                                        ) : (
                                                            <b>{item.latest}</b>
                                                        )}
                                                    </div>
                                                )}
                                            <PackageTools>
                                                <>
                                                    {!op &&
                                                        !item.pinned &&
                                                        !preferenceFor(item) &&
                                                        menu(item, "primary")}
                                                    {!op && item.pinned && (
                                                        <span className="action-status">
                                                            {t("pinned")}
                                                        </span>
                                                    )}
                                                    {!op && !item.pinned && preferenceFor(item) && (
                                                        <Button
                                                            variant="outline"
                                                            onClick={openVersion}
                                                            disabled={
                                                                blocked || infoLoading || infoFailed
                                                            }
                                                        >
                                                            {t("switchSource")}
                                                        </Button>
                                                    )}
                                                    {op && (
                                                        <Button
                                                            disabled={
                                                                stale ||
                                                                reserved.has(key(item)) ||
                                                                (blocked &&
                                                                    !!preferenceFor(item)) ||
                                                                (!queue.current &&
                                                                    (infoLoading || infoFailed))
                                                            }
                                                            onClick={primary}
                                                        >
                                                            <Download />
                                                            {t(
                                                                preferenceFor(item)
                                                                    ? "switchSource"
                                                                    : op === "upgrade" &&
                                                                        item.cask &&
                                                                        saved("caskReinstall") === 1
                                                                      ? "reinstall"
                                                                      : op,
                                                            )}
                                                        </Button>
                                                    )}
                                                    {item.current && item.path && (
                                                        <>
                                                            <Button
                                                                size="icon"
                                                                variant="outline"
                                                                title={t("launchApp")}
                                                                disabled={blockRead}
                                                                onClick={showApplication}
                                                            >
                                                                <ExternalLink />
                                                            </Button>
                                                            <Button
                                                                disabled={blockRead}
                                                                size="icon"
                                                                variant="outline"
                                                                value="finder"
                                                                title={t("finder")}
                                                                aria-label={t("finder")}
                                                                onClick={showApplication}
                                                            >
                                                                <FolderOpen />
                                                            </Button>
                                                        </>
                                                    )}
                                                </>
                                                <>
                                                    {star(item)}
                                                    <Watch
                                                        id={item.repository || "brew:" + key(item)}
                                                        lang={lang}
                                                        following={following}
                                                        toggle={toggleFollow}
                                                    />
                                                    {(!op || !item.latest) && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            title={t(
                                                                preferenceFor(item)
                                                                    ? "switchSource"
                                                                    : "selectVersion",
                                                            )}
                                                            aria-label={t(
                                                                preferenceFor(item)
                                                                    ? "switchSource"
                                                                    : "selectVersion",
                                                            )}
                                                            disabled={
                                                                blocked ||
                                                                item.pinned ||
                                                                infoLoading ||
                                                                infoFailed
                                                            }
                                                            onClick={openVersion}
                                                        >
                                                            <History />
                                                        </Button>
                                                    )}
                                                    {item.current && (
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            aria-label={t(
                                                                exclusions.has(key(item))
                                                                    ? "include"
                                                                    : "exclude",
                                                            )}
                                                            title={t(
                                                                exclusions.has(key(item))
                                                                    ? "include"
                                                                    : "exclude",
                                                            )}
                                                            disabled={!!busy}
                                                            onClick={excludeSelected}
                                                        >
                                                            <UpdateEye
                                                                excluded={exclusions.has(key(item))}
                                                            />
                                                        </Button>
                                                    )}
                                                    {menu(item, "shortcuts")}
                                                </>
                                            </PackageTools>
                                        </div>
                                        {preferenceFor(item) && (
                                            <small className="source-choice">
                                                {item.tap} → {preferenceFor(item)}
                                            </small>
                                        )}
                                        <React.Suspense fallback={null}>
                                            <PackagePanels
                                                item={item}
                                                installed={installed}
                                                lang={lang}
                                                lastCheck={lastCheck}
                                                visit={visit}
                                                panel={panel}
                                                openPanel={openPanel}
                                                following={following}
                                                toggleFollow={toggleFollow}
                                            />
                                        </React.Suspense>
                                    </div>
                                ) : tab === 1 && !updates.length && !error && !stale && !busy ? (
                                    <InstalledShortcut
                                        manager="brew"
                                        lang={lang}
                                        open={showInstalled}
                                    />
                                ) : (
                                    <EmptyState>{t("choosePackage")}</EmptyState>
                                )}
                            </Side>
                        )}
                    </main>
                )}
                <div className="console">
                    {owner ? (
                        <React.Suspense fallback={null}>
                            <Console
                                key={owner + queue.current?.title}
                                lang={lang}
                                manager={owner}
                                job={queue.current}
                            />
                        </React.Suspense>
                    ) : queue.state.recent[0] ? (
                        <LastOperation result={queue.state.recent[0]} lang={lang} />
                    ) : (
                        <output className="command-strip muted">{t("idle")}</output>
                    )}
                </div>
            </div>
        </CatalogContext.Provider>
    );
}
function firstFrame() {
    let shown = false;
    // Hidden webviews may suspend animation frames. Signal from the committed screen.
    function FirstFrame() {
        React.useEffect(() => {
            if (!shown) {
                shown = true;
                void invoke("reveal_window")
                    .catch(() => invoke("reveal_window"))
                    .catch(() => diagnostic("renderError"));
            }
        }, []);
        return null;
    }
    return <FirstFrame />;
}
export function mount(container: HTMLElement) {
    const root = createRoot(container);
    let active = true;
    const show = (node: React.ReactNode) => {
        if (active) {
            root.render(node);
        }
    };
    const ready = firstFrame();
    const start = () => void startApp(show, start, ready);
    start();
    return () => {
        active = false;
        root.unmount();
    };
}

async function startApp(
    show: (node: React.ReactNode) => void,
    retry: () => void,
    ready: React.ReactNode,
) {
    try {
        await invoke("security_rules", { unlock: true, next: null });
    } catch {
        const lang = navigator.language?.startsWith("ru")
            ? 1
            : navigator.language?.startsWith("uk")
              ? 2
              : 0;
        show(
            <div className="grid h-screen place-items-center">
                {ready}
                <Button variant="outline" onClick={retry}>
                    OctoDeck · {labels.retry[lang]}
                </Button>
            </div>,
        );
        return;
    }
    const snapshotRequest = inventory();
    let startup: Promise<[Awaited<typeof snapshotRequest>, ManagerStatus | null]>;
    const render = (problem: string) => {
        // Never resolve native paths before the legacy settings import finishes.
        startup ??= Promise.all([
            snapshotRequest,
            invoke<ManagerStatus>("manager_status", { startup: [] }).catch(() => null),
        ]);
        void startup.then(([snapshot, initial]) =>
            show(<App ready={ready} initial={initial} snapshot={snapshot} problem={problem} />),
        );
    };
    try {
        await initialize(render);
        render("");
    } catch (error) {
        render(String(error));
    }
}
