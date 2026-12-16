import { invoke } from "@tauri-apps/api/core";
import {
    ArrowLeft,
    ArrowRight,
    ArrowUpDown,
    Box,
    Boxes,
    BrainCircuit,
    BrushCleaning,
    CalendarDays,
    ChartNoAxesColumn,
    Check,
    ChevronDown,
    ChevronRight,
    CircleArrowUp,
    Clapperboard,
    Clock3,
    Cloud,
    CodeXml,
    Download,
    ExternalLink,
    Files,
    FileText,
    FolderOpen,
    Gamepad2,
    GitBranch,
    Globe,
    GraduationCap,
    Headphones,
    History,
    Laptop,
    LayoutGrid,
    List,
    ListChecks,
    MessagesSquare,
    Newspaper,
    PackagePlus,
    Palette,
    PanelLeft,
    PanelRight,
    PanelTop,
    Pin,
    RefreshCw,
    Search,
    Server,
    Settings,
    Shapes,
    ShieldCheck,
    SlidersHorizontal,
    Star,
    Stethoscope,
    Wallet,
    Wallpaper,
    Wrench,
} from "lucide-react";
import * as React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";

import { CatalogContext, categories, membership, useCatalogMetadata } from "@/catalog";
import { About } from "@/components/about";
import { Console, hasConsole, tools } from "@/components/console";
import { DiskAccess } from "@/components/disk-access";
import { type Manager, Managers, type View } from "@/components/managers";
import { Artwork, RowIcon } from "@/components/media";
import { Notifications } from "@/components/notifications";
import type { Tap } from "@/components/operations";
import { Overview, Source } from "@/components/overview";
import { PackageActions, UpdateEye } from "@/components/package-actions";
import { Protection } from "@/components/protection";
import { Side } from "@/components/side";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import type { Selection } from "@/components/versions";
import { useIssue } from "@/issues";
import { trustTarget } from "@/notifications";
import { initialize, inventory, type OptionName, save, saved } from "@/preferences";
import { otherName } from "@/source-options";

import { parseTrust } from "./brew-data";
import { labels, languages, message } from "./i18n";

export type Package = {
    host?: string | null;
    repository?: string | null;
    location?: string | null;
    homepage?: string;
    tap: string;
    dependency: boolean;
    path: string | null;
    name: string;
    id: string;
    cask: boolean;
    current: string;
    latest: string;
    pinned: boolean;
    linked?: boolean;
    outdated: boolean;
    description: string;
    dependencies: [string, boolean][];
};
type Key = keyof typeof labels;
const badge = (p: { cask: boolean }) => (
    <span className={p.cask ? "tag cask" : "tag"}>{p.cask ? "Cask" : "Formula"}</span>
);

const pages = [
    "installed",
    "updates",
    "all",
    ...tools,
    "favorites",
    "categories",
    "charts",
    "recent",
    "news",
    "changes",
] as const;
const navIcons = {
    installed: Box,
    updates: CircleArrowUp,
    all: Boxes,
    taps: GitBranch,
    services: Server,
    adopt: PackagePlus,
    bundle: FileText,
    clean: BrushCleaning,
    diagnostics: Stethoscope,
    history: History,
    favorites: Star,
    categories: LayoutGrid,
    charts: ChartNoAxesColumn,
    recent: Clock3,
    news: Newspaper,
    changes: CalendarDays,
} satisfies Record<(typeof pages)[number], typeof Box>;
const categoryIcons = {
    category: LayoutGrid,
    ai: BrainCircuit,
    browsers: Globe,
    communication: MessagesSquare,
    productivity: ListChecks,
    officeTools: Files,
    developerTools: CodeXml,
    designGraphics: Palette,
    audioMusic: Headphones,
    videoMedia: Clapperboard,
    games: Gamepad2,
    securityPrivacy: ShieldCheck,
    financeCrypto: Wallet,
    cloudStorage: Cloud,
    scienceEducation: GraduationCap,
    menuBar: PanelTop,
    utilities: Wrench,
    screensaverWallpaper: Wallpaper,
    other: Shapes,
} satisfies Record<(typeof categories)[number], typeof Box>;
const colors = ["graphite", "yellow", "blue", "violet", "green", "rose"] as const;
const ChangeLog = React.lazy(async () => ({
    default: (await import("./components/changes")).ChangeLog,
}));
const News = React.lazy(async () => ({ default: (await import("./components/news")).News }));
const ReleaseNotes = React.lazy(async () => ({
    default: (await import("./components/news")).ReleaseNotes,
}));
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
const key = (p: Package) => String(p.cask) + ":" + p.id;
function preference(name: OptionName, limit: number) {
    const n = saved(name);
    return Number.isInteger(n) && n >= 0 && n < limit ? n : 0;
}
function usePreference(name: OptionName, limit: number) {
    const [value, setValue] = useState(() => preference(name, limit));
    return [
        value,
        (n: number) => {
            save(name, n);
            setValue(n);
        },
    ] as const;
}
function Choice({
    label,
    options,
    value,
    change,
}: {
    label: string;
    options: readonly string[];
    value: number;
    change: (v: number) => void;
}) {
    const choose = useCallback((v: string) => change(Number(v)), [change]);
    return (
        <Select value={String(value)} onValueChange={choose}>
            <SelectTrigger title={label} aria-label={label}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectGroup>
                    {options.map((name, i) => (
                        <SelectItem key={name} value={String(i)}>
                            {name}
                        </SelectItem>
                    ))}
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}
function UpdateCheck({
    item,
    checked,
    disabled,
    toggle,
}: {
    item: Package;
    checked: boolean;
    disabled: boolean;
    toggle: (id: string) => void;
}) {
    const id = key(item);
    const onChange = useCallback(() => toggle(id), [id, toggle]);
    return (
        <Checkbox
            aria-label={item.id}
            checked={checked}
            disabled={disabled || item.pinned}
            onCheckedChange={onChange}
        />
    );
}
type Outcome = [string, boolean, string | null];
function useBatch(
    eligible: Package[],
    chosen: Package[],
    pick: React.Dispatch<React.SetStateAction<string[]>>,
    busy: boolean,
    setBusy: (state: "updating") => void,
    report: (outcomes: Outcome[]) => void,
    load: (catalog: boolean, failure: string) => Promise<void>,
) {
    const chooseAll = useCallback(() => {
        pick((prev) => [...new Set([...prev, ...eligible.map(key)])]);
    }, [eligible, pick]);
    const upgradeSelected = useCallback(async () => {
        if (busy || !chosen.length) {
            return;
        }
        setBusy("updating");
        report([]);
        let failure = "";
        try {
            report(
                await invoke<Outcome[]>("upgrade_selected", {
                    ids: chosen.map((p) => [p.id, p.cask]),
                }),
            );
        } catch (e) {
            failure = String(e) || "error";
        }
        await load(false, failure);
    }, [busy, chosen, setBusy, report, load]);
    return { chooseAll, upgradeSelected };
}
function App({
    snapshot,
    problem,
}: {
    snapshot: { time: number; rows: Package[] };
    problem: string;
}) {
    const [settings, showSettings] = useState(false);
    const toggleSettings = useCallback(() => showSettings((open) => !open), []);
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape" && !e.defaultPrevented) {
                showSettings(false);
            }
            if (e.metaKey && e.key === ",") {
                e.preventDefault();
                showSettings(true);
            }
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);
    const [lang, setLang] = usePreference("language", 3);
    const [mode, setMode] = usePreference("theme", 3);
    const [accent, setAccent] = usePreference("accent", 6);
    const [layout, setLayout] = usePreference("view", 2);
    const toggleLayout = useCallback(() => setLayout(1 - layout), [layout, setLayout]);
    const [kind, setKind] = useState(0);
    const [page, setPage] = useState(0);
    const [selected, select] = useState("");
    const [query, setQuery] = useState("");
    const [manager, chooseManager] = useState<Manager>("brew");
    const [view, setView] = useState<View>("installed");
    const globalPage = manager !== "brew";
    const switchManager = useCallback((m: Manager) => {
        chooseManager(m);
        setView("installed");
    }, []);
    const [tab, setTab] = useState(0);
    const [lastCheck, checkTime] = useState(snapshot.time);
    const [stale, markStale] = useState(true);
    const [packages, setPackages] = useState<Package[]>(snapshot.rows);
    const metadata = useCatalogMetadata();
    const memberships = useMemo(
        () => new Map(packages.map((p) => [key(p), membership(metadata, p)])),
        [metadata, packages],
    );
    const [selection, setSelection] = useState<Selection>();
    const chooseVersion = useCallback(
        (target: Package, fromTap: boolean) => setSelection({ item: target, source: fromTap }),
        [],
    );
    const closeVersion = useCallback(() => setSelection(undefined), []);
    const [preferred, setPreferred] = useState(() => saved("preferredSources"));
    const preferenceFor = useCallback(
        (p: Package) =>
            p.current
                ? (preferred.find((s) => s.startsWith(key(p) + "="))?.split("=")[1] ?? "")
                : "",
        [preferred],
    );
    const rememberSource = useCallback(
        (p: Package, target: string, activated = false) => {
            const origin = p.tap + "/" + p.id.split("/").at(-1);
            const reverse = target.startsWith("homebrew/core/")
                ? target.slice("homebrew/core/".length)
                : target;
            const next = preferred.filter(
                (s) =>
                    !s.startsWith(key(p) + "=") &&
                    !(activated && s === "false:" + reverse + "=" + origin),
            );
            if (target) {
                next.push(key(p) + "=" + target);
            }
            save("preferredSources", next);
            setPreferred(next);
        },
        [preferred],
    );
    const [excluded, setExcluded] = useState(() => saved("excluded"));
    const [source, setSource] = useState("");
    const [groupFavorites, setGroupFavorites] = useState(false);
    const [group, setGroup] = useState(0);
    const [status, setStatus] = useState(0);
    const news = pages[tab] === "news";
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
    const operational = globalPage || changes || news || (tab >= 3 && tab < 10);
    const browsing = taps || (!changes && !news && (tab === 2 || tab >= 10));
    const [favorites, saveFavorites] = useState(() => saved("favorites"));
    const [left, setLeft] = usePreference("collapse", 2);
    const [hideRight, setRight] = usePreference("hideRight", 2);
    const [density, setDensity] = usePreference("density", 3);
    const [font, setFont] = usePreference("font", 3);
    const [fontSize, setSize] = usePreference("fontSize", 5);
    const [motion, setMotion] = usePreference("motion", 4);
    const [panel, openPanel] = useState(0);
    const [period, setPeriod] = useState(0);
    const [sort, setSort] = useState(0);

    const [recentPeriod, setRecentPeriod] = useState(0);
    const windowDays = [30, 90, 365][tab === 13 ? recentPeriod : period];
    const days = tab === 13 ? 0 : windowDays;

    const [widths, resize] = useState(() => saved("widths"));
    const drag = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            const i = Number(e.currentTarget.dataset.side);
            const start = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
            const el = e.currentTarget;
            let finalWidths = widths;
            const move = (event: PointerEvent) => {
                if (event.buttons !== 1) {
                    return;
                }
                const w = [...widths];
                w[i] = Math.max(
                    i ? 308 : 190,
                    Math.min(i ? 475 : 275, widths[i] + (event.clientX - start) * (i ? -1 : 1)),
                );
                resize(w);
                finalWidths = w;
            };
            el.addEventListener("pointermove", move);
            el.addEventListener(
                "lostpointercapture",
                () => {
                    el.removeEventListener("pointermove", move);
                    if (finalWidths !== widths) {
                        save("widths", finalWidths);
                    }
                },
                { once: true },
            );
        },
        [widths],
    );
    const collapse = useCallback(() => setLeft(1 - left), [setLeft, left]);
    const toggleDetails = useCallback(() => setRight(1 - hideRight), [hideRight, setRight]);
    const switchPanel = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => openPanel(+e.currentTarget.value),
        [],
    );
    const toggleSort = useCallback(() => setSort((v) => (v + 1) % 3), []);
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
    useEffect(() => {
        document.documentElement.style.fontSize = [13, 12, 14, 15, 16][fontSize] + "px";
        document.documentElement.style.fontFamily = [
            "-apple-system, BlinkMacSystemFont, sans-serif",
            "Helvetica Neue, sans-serif",
            "Menlo, monospace",
        ][font];
        document.documentElement.dataset.motion = String(motion);
        document.documentElement.style.setProperty("--row", [54, 45, 64][density] + "px");
    }, [fontSize, font, motion, density]);

    const [filterOpen, setFilterOpen] = useState(false);
    const toggleFilters = useCallback(() => setFilterOpen((open) => !open), []);

    const [tapRows, setTapRows] = useState<Tap[] | null>(null);
    const [catalog, setCatalog] = useState(false);
    const [busy, setBusy] = useState<"loading" | "updating" | null>("loading");
    const blocked = !!busy || stale;
    const [error, setError] = useState("");
    const [warning, warn] = useState("");
    const t = (k: Key) => labels[k][lang];
    useEffect(() => {
        document.documentElement.lang = ["en", "ru", "uk"][lang];
        const media = matchMedia("(prefers-color-scheme: dark)");
        const update = () => {
            document.documentElement.classList.toggle(
                "dark",
                mode === 2 || (mode === 0 && media.matches),
            );
        };
        update();
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, [lang, mode]);
    useEffect(() => {
        document.documentElement.dataset.accent = colors[accent];
    }, [accent]);
    const [picked, pick] = useState<string[]>([]);
    const [outcomes, report] = useState<Outcome[]>([]);
    const togglePackage = useCallback(
        (id: string) =>
            pick((items) => (items.includes(id) ? items.filter((v) => v !== id) : [...items, id])),
        [],
    );
    const clearPicked = useCallback(() => pick([]), []);
    const request = useCallback(
        (includeCatalog: boolean, reuse = false) =>
            invoke<[Package[], string, Tap[] | null]>("load", { catalog: includeCatalog, reuse })
                .then(([rows, notice, repositories]) => {
                    setTapRows(repositories ?? null);
                    const time = Date.now();

                    if (!reuse) {
                        checkTime(time);
                    }
                    markStale(false);
                    setPackages(rows);
                    warn((previous) =>
                        reuse ? [previous, notice].filter(Boolean).join("\n") : notice,
                    );
                    return setCatalog(includeCatalog);
                })
                .catch((e: unknown) => {
                    setError(String(e) || "error");
                    setCatalog(false);
                    markStale(true);
                })
                .finally(() => setBusy(null)),
        [],
    );
    useEffect(() => {
        void request(false);
    }, [request]);
    const load = useCallback(
        (withCatalog: boolean, failure = "") => {
            clearPicked();
            setBusy("loading");
            setError(failure);
            warn("");
            return request(withCatalog);
        },
        [request, clearPicked],
    );
    const [hideInstalled, setHideInstalled] = useState(false);
    const installed = useMemo(() => packages.filter((p) => p.current), [packages]);
    const updates = installed.filter((p) => p.outdated && !excluded.includes(key(p)));
    const sources = useMemo(
        () => [
            "",
            ...new Set(
                packages
                    .map((p) => p.tap)
                    .filter(Boolean)
                    .toSorted(),
            ),
        ],
        [packages],
    );
    const currentSource = sources.includes(source) ? source : "";
    const changeSource = useCallback(
        (i: number) => {
            setSource(sources[i] ?? "");
            setPage(0);
        },
        [sources],
    );
    const changeGroup = useCallback((i: number) => {
        setGroup(i);
        setPage(0);
    }, []);
    const changeStatus = useCallback((i: number) => {
        setStatus(i);
        setPage(0);
    }, []);
    const toggleExclude = useCallback(
        (p: Package) => {
            const id = key(p);
            const next = excluded.includes(id)
                ? excluded.filter((entry) => entry !== id)
                : [...excluded, id];
            setExcluded(next);
            save("excluded", next);
            pick((prev) => prev.filter((entry) => entry !== id));
        },
        [excluded],
    );
    const retryFailed = useCallback(() => {
        const failed = new Set(
            outcomes.filter((o) => o[2] !== null).map(([id, cask]) => String(cask) + ":" + id),
        );
        pick(
            packages
                .filter(
                    (p) =>
                        p.outdated && !p.pinned && !excluded.includes(key(p)) && failed.has(key(p)),
                )
                .map(key),
        );
    }, [packages, outcomes, excluded]);
    const filterChoices = useMemo(
        () => ({
            status: [
                labels.all[lang],
                labels.outdated[lang],
                labels.pinned[lang],
                labels.dependency[lang],
                labels.excluded[lang],
            ],
            categories: categories.map((k) => labels[k][lang]),
            sources: sources.map((name) => name || labels.source[lang]),
        }),
        [lang, sources],
    );
    const [feedRevision, reloadFeed] = useState(0);
    const [recentStats, setRecentStats] = useState<{
        revision: number;
        windowDays: number;
        counts: Record<string, string>;
    }>();
    useEffect(() => {
        if (globalPage || tab !== 13) {
            return undefined;
        }
        let active = true;
        void invoke<Record<string, string>>("discovery", { days: windowDays, cask: true })
            .then(
                (counts) =>
                    active && setRecentStats({ revision: feedRevision, windowDays, counts }),
            )
            .catch(() => false);
        return () => {
            active = false;
        };
    }, [globalPage, tab, feedRevision, windowDays]);
    const feedId =
        !globalPage && !changes && !news && tab >= 12
            ? [tab, windowDays, feedRevision].join(":")
            : "";
    const [response, receive] = useState<{ id: string; data?: Record<string, string> }>();
    const feed = feedId === response?.id && response.data ? response.data : {};
    const feedState = !feedId
        ? ""
        : response?.id !== feedId
          ? "loading"
          : response.data
            ? ""
            : "error";
    useEffect(() => {
        if (!feedId) {
            return undefined;
        }
        let active = true;
        const fetchFeed = async (cask: boolean) => {
            const since =
                days === 0 ? new Date(Date.now() - windowDays * 86400000).toISOString() : null;
            const values = await invoke<Record<string, string>>("discovery", { days, cask, since });
            return Object.entries(values).map(
                ([id, value]) => [String(cask) + ":" + id, value] as const,
            );
        };
        void Promise.all(days ? [fetchFeed(false), fetchFeed(true)] : [fetchFeed(true)])
            .then((parts) => Object.fromEntries(parts.flat()))
            .then((data) => active && receive({ id: feedId, data }))
            .catch(() => active && receive({ id: feedId }));
        return () => {
            active = false;
        };
    }, [feedId, days, windowDays]);
    const scope =
        globalPage || changes || news
            ? []
            : tab === 0
              ? installed
              : tab === 1
                ? updates
                : tab === 10
                  ? packages.filter((p) => favorites.includes(key(p)))
                  : tab >= 12
                    ? packages.filter(
                          (p) =>
                              Object.hasOwn(feed, key(p)) &&
                              p.tap === (p.cask ? "homebrew/cask" : "homebrew/core"),
                      )
                    : browsing
                      ? packages
                      : [];
    const term = query.trim().toLowerCase();
    const filtered = scope.filter(
        (p) =>
            (!currentSource || p.tap === currentSource) &&
            (!group || memberships.get(key(p))?.includes(group)) &&
            (!status ||
                [false, p.outdated, p.pinned, p.dependency, excluded.includes(key(p))][status]) &&
            (!browsing || !hideInstalled || !p.current) &&
            (!kind || kind === (p.cask ? 2 : 1)) &&
            [p.name, p.id, p.description].some((v) => v.toLowerCase().includes(term)),
    );
    if (sort === 1) {
        filtered.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sort === 2) {
        filtered.sort((a, b) => b.name.localeCompare(a.name));
    } else if (tab === 12) {
        filtered.sort((a, b) => Number(feed[key(b)]) - Number(feed[key(a)]));
    } else if (tab === 13) {
        filtered.sort((a, b) => feed[key(b)].localeCompare(feed[key(a)]));
    }
    const grouped = tab === 11 || (tab === 10 && groupFavorites);
    const overview = grouped && !group && (!term || tab === 10);
    const favoriteMode = useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            setGroupFavorites(event.currentTarget.value === "categories");
            changeGroup(0);
            select("");
        },
        [changeGroup],
    );
    const totals = categories.map(() => 0);
    if (overview) {
        for (const pkg of filtered) {
            for (const index of memberships.get(key(pkg)) ?? []) {
                totals[index] += 1;
            }
        }
    }
    const eligible = filtered.filter((p) => p.outdated && !p.pinned && !preferenceFor(p));
    const chosen = updates.filter((p) => picked.includes(key(p)) && !preferenceFor(p));
    const hiddenCount = chosen.filter((p) => !filtered.includes(p)).length;
    const { chooseAll, upgradeSelected } = useBatch(
        eligible,
        chosen,
        pick,
        blocked,
        setBusy,
        report,
        load,
    );
    const last = Math.max(0, Math.ceil(filtered.length / pageSize) - 1);
    const index = Math.min(last, page);
    const rows = filtered.slice(index * pageSize, (index + 1) * pageSize);
    const row = taps
        ? packages.find((p) => key(p) === selected)
        : (rows.find((p) => key(p) === selected) ?? rows[0]);
    const [extra, setExtra] = useState<{ row: Package; details?: Package }>();
    const needsInfo =
        !globalPage && !overview && !hideRight && !!row && !row.current && !row.latest;
    useEffect(() => {
        if (!needsInfo || busy) {
            return undefined;
        }
        let active = true;
        const timer = setTimeout(() => {
            void invoke<Package>("details", { id: row.id, cask: row.cask })
                .then((details) => active && setExtra({ row, details }))
                .catch(() => active && setExtra({ row }));
        }, 240);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [needsInfo, busy, row]);
    const item = extra?.row === row ? (extra?.details ?? row) : row;
    const infoLoading = needsInfo && extra?.row !== row;
    const infoFailed = needsInfo && extra?.row === row && !extra?.details;

    const op = !item?.current
        ? "install"
        : item.outdated && !item.pinned && !excluded.includes(key(item))
          ? "upgrade"
          : null;
    const execute = useCallback(
        async (target: Package) => {
            if (blocked) {
                return;
            }
            if (preferenceFor(target)) {
                chooseVersion(target, true);
                return;
            }
            setBusy("updating");
            let failure = "";
            try {
                await invoke("change", {
                    id: target.id,
                    cask: target.cask,
                    install: !target.current,
                });
            } catch (e) {
                failure = String(e) || "error";
            }
            await load(browsing, failure);
        },
        [blocked, browsing, load, preferenceFor, chooseVersion],
    );
    const showApplication = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            if (!item?.path || !item.current || blocked) {
                return;
            }
            void invoke("show_application", {
                id: item.id,
                reveal: e.currentTarget.value === "finder",
            }).catch((err) => setError(String(err)));
        },
        [item, blocked],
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
    const navigate = useCallback(
        function (i: number) {
            setSource("");
            setStatus(0);
            setGroup(0);
            setFilterOpen(false);
            setTab(i);
            setSort(0);
            openPanel(0);
            setHideInstalled(false);
            showSettings(false);
            setPage(0);
            setQuery("");
            setKind(i === 13 ? 2 : 0);
            select("");
            if (
                pages[i] !== "news" &&
                pages[i] !== "changes" &&
                (i === 2 || i >= 10 || pages[i] === "adopt" || pages[i] === "taps") &&
                !catalog
            ) {
                if (!stale && Date.now() - lastCheck < 60000) {
                    setBusy("loading");
                    setError("");
                    void request(true, true);
                } else {
                    void load(true);
                }
            }
        },
        [catalog, load, stale, lastCheck, request],
    );
    const changePage = useCallback((i: number) => {
        setPage(i);
        select("");
    }, []);
    const chooseAccent = useCallback(
        function (e: React.MouseEvent<HTMLButtonElement>) {
            setAccent(Number(e.currentTarget.value));
        },
        [setAccent],
    );
    const switchTab = useCallback(
        function (e: React.MouseEvent<HTMLButtonElement>) {
            navigate(Number(e.currentTarget.value));
        },
        [navigate],
    );
    const refresh = useCallback(
        function () {
            reloadFeed((v) => v + 1);
            void load(browsing);
        },
        [load, browsing],
    );
    const search = useCallback(
        function (e: React.ChangeEvent<HTMLInputElement>) {
            setQuery(e.target.value);
            changePage(0);
        },
        [changePage],
    );
    const filter = useCallback(
        function (event: React.MouseEvent<HTMLButtonElement>) {
            setKind(Number(event.currentTarget.value));
            changePage(0);
        },
        [changePage],
    );
    const bootstrap = useCallback(function () {
        void invoke("bootstrap").catch((e) => setError(String(e)));
    }, []);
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
        [setRight],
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
    const toggleInstalled = useCallback(
        (checked: boolean | "indeterminate") => {
            setHideInstalled(checked === true);
            changePage(0);
        },
        [changePage],
    );
    const choices = useMemo(
        () => ({
            modes: [labels.system[lang], labels.light[lang], labels.dark[lang]],
            kinds: [labels.allKinds[lang], labels.formula[lang], labels.cask[lang]],
        }),
        [lang],
    );
    const kindTabs = (
        <fieldset
            className="tabs package-kinds"

            aria-label={t("kind")}
        >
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
        </fieldset>
    );
    const counts = [
        installed.length,
        updates.length,
        catalog ? packages.length : null,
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
    ];
    const visit = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const id = e.currentTarget.dataset.id;
            const position = installed.findIndex((p) => key(p) === id);
            if (position < 0 || !id || busy) {
                return;
            }
            navigate(0);
            setPage(Math.floor(position / pageSize));
            select(id);
            requestAnimationFrame(() => {
                document
                    .querySelector('.scroll [data-state="selected"]')
                    ?.scrollIntoView?.({ block: "nearest" });
                document.querySelector("aside")?.scrollTo?.(0, 0);
            });
        },
        [installed, navigate, busy],
    );
    const goUpdates = useCallback(() => navigate(1), [navigate]);
    const title = pages[tab];
    useIssue("ToolAtlas", problem ? t("configError") + " · ~/.config/toolatlas/settings.json" : "");
    useIssue("Homebrew · " + t("catalog"), feedState === "error" ? t("offlineFeed") : "");
    useIssue(
        "Homebrew · " + t("updates"),
        outcomes
            .filter((o) => o[2] !== null)
            .map(([id, , reason]) => id + " · " + message(reason ?? "", lang))
            .join("\n"),
    );
    const repository =
        item?.repository ??
        item?.homepage?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/?$/i)?.[1];
    const panelIndex =
        panel === 3 && !repository ? 0 : panel === 2 && (!item?.path || !item.current) ? 0 : panel;
    const star = (p: Package) => {
        const active = favorites.includes(key(p)),
            label = t(active ? "unfavorite" : "addFavorite");
        return (
            <Button
                aria-pressed={active}
                size="icon"
                variant="ghost"
                title={label}
                aria-label={label}
                className="star"
                value={key(p)}
                onClick={flipFavorite}
            >
                <Star />
            </Button>
        );
    };
    const menu = (p: Package) => (
        <PackageActions
            key={"actions:" + key(p) + ":" + p.current}
            item={p}
            installed={installed}
            lang={lang}
            busy={blocked}
            setBusy={setBusy}
            load={load}
            catalog={browsing}
            execute={execute}
            choose={chooseVersion}
            toggleExclude={toggleExclude}
            excluded={excluded.includes(key(p))}
        />
    );
    const summary = (p: Package) => (
        <div className="pkg">
            {tab === 1 && (
                <UpdateCheck
                    item={p}
                    disabled={!!busy || !!preferenceFor(p)}
                    checked={!preferenceFor(p) && picked.includes(key(p))}
                    toggle={togglePackage}
                />
            )}
            <RowIcon key={p.path} item={p} />
            <div className="identity">
                <div>
                    <b title={p.name}>{p.name}</b>
                    {badge(p)}
                    <Source item={p} lang={lang} />
                    {p.current && (
                        <UpdateEye excluded={excluded.includes(key(p))} lang={lang} />
                    )}
                    {!p.cask && p.linked === false && otherName(p.id, preferenceFor(p)) && (
                        <span className="tag" title={preferenceFor(p)}>
                            {t("unlinked")}
                        </span>
                    )}
                    {p.dependency && <small title={t("dependency")}>↳</small>}
                    {p.pinned && (
                        <span className="tag pinned">
                            <Pin />
                            {t("pinned")}
                        </span>
                    )}
                </div>
                <small title={p.description}>{p.description || p.id}</small>
            </div>
        </div>
    );
    const version = (p: Package) => (
        <div className="version" title={[p.current, p.latest].filter(Boolean).join(" → ")}>
            {tab === 12 ? (
                Number(feed[key(p)]).toLocaleString()
            ) : tab === 13 ? (
                <div className="recent-count">
                    <span>{feed[key(p)]?.slice(0, 10)}</span>
                    <small title={t("installs") + " · " + windowDays + " " + t("days")}>
                        <Download />
                        {recentStats?.revision === feedRevision &&
                        recentStats.windowDays === windowDays &&
                        recentStats.counts[p.id] !== undefined
                            ? Number(recentStats.counts[p.id]).toLocaleString()
                            : "—"}
                    </small>
                </div>
            ) : (
                <>
                    <span>{p.current || p.latest}</span>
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
    const side = !hideRight && (globalPage || (!changes && !overview));
    const revealSide = useCallback(() => setRight(0), [setRight]);
    const inspectTap = useCallback(
        (id: string) => {
            select(id);
            openPanel(0);
            setRight(0);
        },
        [setRight],
    );
    const applyTrust = useCallback(
        (result: string) => {
            const { tap, added, message: resultText } = parseTrust(result);
            setTapRows((entries) => entries?.map((r) => (r.name === tap.name ? tap : r)) ?? null);
            if (catalog) {
                setPackages((entries) =>
                    entries
                        .filter((p) => p.tap !== tap.name || p.current)
                        .concat(added)
                        .toSorted((a, b) => a.name.localeCompare(b.name)),
                );
            }
            if (tap.trusted) {
                warn((text) =>
                    text
                        .split("\n")
                        .filter(
                            (line) => trustTarget(line.replace(/^Warning:\s*/iu, "")) !== tap.name,
                        )
                        .join("\n"),
                );
                setError((text) =>
                    trustTarget(text.replace(/^Error:\s*/iu, "")) === tap.name ? "" : text,
                );
            }
            return resultText;
        },
        [catalog],
    );
    const variableWidths = useMemo<React.CSSProperties & Record<"--left" | "--right", string>>(
        () => ({
            "--left": left ? "54px" : "min(" + widths[0] + "px,21vw)",
            "--right": side ? "min(" + widths[1] + "px,32vw)" : "0px",
        }),
        [side, left, widths],
    );
    const changePeriod = useCallback(
        (i: number) => {
            if (tab === 13) {
                setRecentPeriod(i);
            } else {
                setPeriod(i);
            }
            changePage(0);
        },
        [tab, changePage],
    );
    const periods = useMemo(() => [30, 90, 365].map((n) => n + " " + labels.days[lang]), [lang]);
    return (
        <CatalogContext.Provider value={metadata}>
            <div className={left ? "shell collapsed" : "shell"} style={variableWidths}>
                <header>
                    <strong>
                        <img alt="" src={new URL("../src-tauri/mark.svg", import.meta.url).href} />
                        ToolAtlas
                    </strong>
                    <Button
                        size="icon"
                        variant="ghost"
                        onClick={collapse}
                        aria-label={t("navigation")}
                        title={t("navigation")}
                    >
                        <PanelLeft />
                    </Button>
                    <div className="grow" />
                    {!settings && !operational && (
                        <Button
                            size="icon"
                            variant="ghost"
                            disabled={!!busy}
                            onClick={refresh}
                            title={t("refresh")}
                            aria-label={t("refresh")}
                        >
                            <RefreshCw className={busy ? "animate-spin" : ""} />
                        </Button>
                    )}
                    {settings ? (
                        <Button variant="outline" onClick={toggleSettings}>
                            <ArrowLeft data-icon="inline-start" />
                            {t("back")}
                        </Button>
                    ) : (
                        <>
                            {" "}
                            <Button
                                variant="ghost"
                                size="icon"
                                hidden={operational || overview}
                                onClick={toggleLayout}
                                title={t(layout ? "showList" : "showCards")}
                                aria-label={t(layout ? "showList" : "showCards")}
                            >
                                {layout ? <List /> : <LayoutGrid />}
                            </Button>
                            <Notifications
                                lang={lang}
                                warning={warning}
                                error={error}
                                busy={!!busy}
                                updates={globalPage ? undefined : updates.length}
                                goUpdates={goUpdates}
                                setBusy={setBusy}
                                refresh={applyTrust}
                            />
                            <Button
                                variant="ghost"
                                size="icon"
                                title={t("settings")}
                                aria-label={t("settings")}
                                onClick={toggleSettings}
                            >
                                <Settings />
                            </Button>
                            {(globalPage || (!changes && !overview)) && (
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
                {settings && (
                    <main className="settings">
                        <section>
                            <h1>{t("settings")}</h1>
                            <h2>{t("appearance")}</h2>
                            <div className="setting">
                                <span>{t("theme")}</span>{" "}
                                <Choice
                                    label={t("theme")}
                                    value={mode}
                                    change={setMode}
                                    options={choices.modes}
                                />
                            </div>
                            <div className="setting">
                                <span>
                                    {t("accent")}
                                    <small>{t(colors[accent])}</small>
                                </span>{" "}
                                <fieldset className="swatches" aria-label={t("accent")}>
                                    {colors.map((c, i) => (
                                        <Button
                                            key={c}
                                            variant="ghost"
                                            size="icon"
                                            aria-label={t(c)}
                                            title={t(c)}
                                            aria-pressed={accent === i}
                                            value={i}
                                            onClick={chooseAccent}
                                        >
                                            <span data-accent={c} />
                                        </Button>
                                    ))}
                                </fieldset>
                            </div>
                            <h2>{t("interface")}</h2>
                            {(
                                [
                                    [
                                        "density",
                                        density,
                                        setDensity,
                                        [t("standard"), t("compact"), t("roomy")],
                                    ],
                                    [
                                        "font",
                                        font,
                                        setFont,
                                        [t("system"), "Helvetica Neue", "Menlo"],
                                    ],
                                    [
                                        "fontSize",
                                        fontSize,
                                        setSize,
                                        ["13 px", "12 px", "14 px", "15 px", "16 px"],
                                    ],
                                    [
                                        "motion",
                                        motion,
                                        setMotion,
                                        [t("both"), t("trace"), t("response"), t("offMotion")],
                                    ],
                                ] as const
                            ).map(([name, value, change, options]) => (
                                <div key={name} className="setting">
                                    <span>{t(name)}</span>
                                    <Choice
                                        label={t(name)}
                                        value={value}
                                        change={change}
                                        options={options}
                                    />
                                </div>
                            ))}
                            <div className="setting">
                                <span>{t("language")}</span>{" "}
                                <Choice
                                    label={t("language")}
                                    value={lang}
                                    change={setLang}
                                    options={languages}
                                />
                            </div>
                            <DiskAccess lang={lang} />
                            <About lang={lang} />
                        </section>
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
                <main hidden={settings} className={operational ? "tool-page" : undefined}>
                    <nav>
                        {!left && <div className="grip" data-side="0" onPointerDown={drag} />}
                        <Managers
                            lang={lang}
                            manager={manager}
                            choose={switchManager}
                            go={setView}
                            busy={!!busy}
                            view={view}
                        />
                        {!globalPage &&
                            (
                                [
                                    ["brewCatalog", [11, 12, 13, 2]],
                                    ["library", [0, 1, 10, 14]],
                                    ["manageGroup", [3, 4, 5]],
                                    ["toolGroup", [6, 7, 8, 15, 9]],
                                ] as const
                            ).map(([name, indices]) => (
                                <div key={name} className="group-nav">
                                    <small>{t(name)}</small>
                                    {indices.map((i) => {
                                        const Icon = navIcons[pages[i]];
                                        return (
                                            <Button
                                                title={t(pages[i])}
                                                aria-label={t(pages[i])}
                                                key={i}
                                                variant={tab === i ? "secondary" : "ghost"}
                                                disabled={!!busy}
                                                aria-current={tab === i ? "page" : undefined}
                                                value={i}
                                                onClick={switchTab}
                                            >
                                                <Icon />
                                                <span>{t(pages[i])}</span>
                                                <small
                                                    className={
                                                        i === 1 && updates.length ? "counter" : ""
                                                    }
                                                >
                                                    {counts[i]}
                                                </small>
                                            </Button>
                                        );
                                    })}
                                </div>
                            ))}
                        <footer>
                            <Laptop />
                            <span>{t("thisMac")} · arm64</span>
                        </footer>
                    </nav>
                    {(globalPage || !hasConsole(title)) && <Console busy={!!busy} lang={lang} />}
                    <React.Suspense fallback={t("loading")}>
                        {globalPage && view !== "history" && view !== "news" ? (
                            <GlobalPackages
                                key={manager + view}
                                following={following}
                                toggle={toggleFollow}
                                manager={manager}
                                view={view}
                                lang={lang}
                                side={side}
                                reveal={revealSide}
                                drag={drag}
                                busy={!!busy}
                                setBusy={setBusy}
                            />
                        ) : !globalPage && changes ? (
                            <ChangeLog kind={kind} lang={lang} badge={badge}>
                                {kindTabs}
                            </ChangeLog>
                        ) : (globalPage ? view === "news" : news) ? (
                            <News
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
                                key={globalPage ? "shared-history" : title}

                                side={side && (globalPage || !taps || !item)}
                                drag={drag}
                                reveal={revealSide}
                                inspect={inspectTap}
                                selected={selected}
                                page={globalPage ? "history" : tools[tab - 3]}
                                lang={lang}
                                busy={!!busy}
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
                                    <div className="bar">
                                        <h1>
                                            {t(title)}{" "}
                                            {grouped && !!group && " / " + t(categories[group])}
                                        </h1>
                                        <small>{filtered.length}</small>
                                        {tab === 10 && (
                                            <fieldset
                                                className="tabs package-kinds"
                                                aria-label={t("favorites")}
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
                                            </fieldset>
                                        )}
                                        {(tab === 12 || tab === 13) && (
                                            <Choice
                                                label={t("period")}
                                                value={tab === 13 ? recentPeriod : period}
                                                change={changePeriod}
                                                options={periods}
                                            />
                                        )}
                                    </div>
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
                                        <Button
                                            variant={filterOpen ? "secondary" : "outline"}
                                            onClick={toggleFilters}
                                        >
                                            <SlidersHorizontal />
                                            {t("filters")}
                                            {currentSource || group || status || hideInstalled
                                                ? " •"
                                                : ""}
                                        </Button>
                                        <Button
                                            size="icon"
                                            variant={sort ? "secondary" : "ghost"}
                                            title={
                                                sort === 2 ? "Z → A" : sort ? "A → Z" : t("name")
                                            }
                                            onClick={toggleSort}
                                        >
                                            <ArrowUpDown />
                                        </Button>
                                    </div>
                                    {filterOpen && (
                                        <div className="batch filters">
                                            <Choice
                                                label={t("source")}
                                                options={filterChoices.sources}
                                                value={sources.indexOf(currentSource)}
                                                change={changeSource}
                                            />
                                            <Choice
                                                label={t("category")}
                                                options={filterChoices.categories}
                                                value={group}
                                                change={changeGroup}
                                            />
                                            <Choice
                                                label={t("filters")}
                                                options={filterChoices.status}
                                                value={status}
                                                change={changeStatus}
                                            />
                                        </div>
                                    )}
                                    {browsing && filterOpen && (
                                        <label className="flex items-center gap-2 mb-3">
                                            <Checkbox
                                                checked={hideInstalled}
                                                onCheckedChange={toggleInstalled}
                                            />
                                            {t("hideInstalled")}
                                        </label>
                                    )}
                                    {tab === 1 && (
                                        <>
                                            {!!updates.length && (
                                                <div className="batch">
                                                    <Button
                                                        size="sm"
                                                        variant="outline"
                                                        disabled={blocked || !eligible.length}
                                                        onClick={chooseAll}
                                                    >
                                                        {t("pickAll")} · {eligible.length}
                                                    </Button>
                                                    {!!chosen.length && (
                                                        <>
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                disabled={!!busy}
                                                                onClick={clearPicked}
                                                            >
                                                                {t("clear")}
                                                            </Button>
                                                            <Button
                                                                size="sm"
                                                                disabled={blocked}
                                                                onClick={upgradeSelected}
                                                            >
                                                                {t("upgradeSelected")} ·{" "}
                                                                {chosen.length}
                                                            </Button>
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                            {!!chosen.length && (
                                                <details>
                                                    <summary>
                                                        {t("selected")} · {chosen.length} ·{" "}
                                                        {t("hiddenCount")} · {hiddenCount}
                                                    </summary>
                                                    {chosen.map((p) => (
                                                        <div key={key(p)}>
                                                            <code>
                                                                brew upgrade --
                                                                {p.cask ? "cask" : "formula"} {p.id}
                                                            </code>
                                                            {p.id} ·{" "}
                                                            {t(p.cask ? "cask" : "formula")} ·{" "}
                                                            {p.current} → {p.latest}
                                                        </div>
                                                    ))}
                                                </details>
                                            )}
                                            {outcomes.some((o) => o[2] === null) && (
                                                <details>
                                                    <summary>
                                                        {t("success")} ·{" "}
                                                        {
                                                            outcomes.filter((o) => o[2] === null)
                                                                .length
                                                        }
                                                    </summary>
                                                    {outcomes
                                                        .filter((o) => o[2] === null)
                                                        .map(([id, cask]) => (
                                                            <div key={String(cask) + id}>
                                                                {id} ·{" "}
                                                                {t(cask ? "cask" : "formula")} ·{" "}
                                                                {t("success")}
                                                            </div>
                                                        ))}
                                                </details>
                                            )}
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
                                    {(busy || feedState === "loading") && (
                                        <output className="pending">{t(busy || "loading")}</output>
                                    )}
                                    {error === "missing" && (
                                        <div>
                                            <h2>{t("missing")}</h2>
                                            <p>{t("terminal")}</p>
                                            <Button onClick={bootstrap}>{t("setup")}</Button>
                                        </div>
                                    )}
                                    {!busy && !feedState && !error && !rows.length && (
                                        <p>{t(tab === 1 && !updates.length ? "fresh" : "empty")}</p>
                                    )}
                                    <div className="scroll" key={index + ":" + tab + query + kind}>
                                        {overview ? (
                                            <div className="categories">
                                                {categories.slice(1).map((k, i) => {
                                                    const Icon = categoryIcons[k];
                                                    if (
                                                        !totals[i + 1] &&
                                                        (kind === 1 || tab === 10)
                                                    ) {
                                                        return null;
                                                    }
                                                    return (
                                                        <Button
                                                            variant="outline"
                                                            key={k}
                                                            value={i + 1}
                                                            onClick={chooseCategory}
                                                        >
                                                            <span className="category-symbol">
                                                                <Icon />
                                                            </span>
                                                            <b>{t(k)}</b>
                                                            <ChevronRight />
                                                            <small>{totals[i + 1]}</small>
                                                        </Button>
                                                    );
                                                })}
                                            </div>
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
                                                                        {t("installs") +
                                                                            " · " +
                                                                            windowDays +
                                                                            " " +
                                                                            t("days")}
                                                                    </small>
                                                                )}
                                                            </TableHead>
                                                            <TableHead aria-label={t("actions")} />
                                                        </TableRow>
                                                    </TableHeader>
                                                    <TableBody>
                                                        {rows.map((p) => (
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
                                                                <TableCell>{summary(p)}</TableCell>
                                                                <TableCell>{version(p)}</TableCell>
                                                                <TableCell>{actions(p)}</TableCell>
                                                            </TableRow>
                                                        ))}
                                                    </TableBody>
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
                                    </div>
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
                    {!globalPage && side && (!operational || (taps && item)) && (
                        <Side drag={drag} label={t("details")}>
                            {item ? (
                                <div className="inspector" key={key(item)}>
                                    <div className="hero">
                                        <Artwork
                                            key={key(item)}
                                            item={item}
                                            label={t("screenshot")}
                                        />
                                        <div className="identity">
                                            <h2 title={item.name}>{item.name}</h2>
                                            {badge(item)} <Source item={item} lang={lang} />
                                            {item.current && (
                                                <UpdateEye excluded={excluded.includes(key(item))} lang={lang} />
                                            )}
                                        </div>
                                        {star(item)}
                                        {menu(item)}
                                    </div>
                                    <p>
                                        {infoLoading
                                            ? t("loading")
                                            : infoFailed
                                              ? t("retry")
                                              : item.description}
                                    </p>
                                    <div className={op ? "install-block" : undefined}>
                                        {item.latest &&
                                            (!item.current || item.latest !== item.current) && (
                                                <div className="target-version">
                                                    <small>
                                                        {t(
                                                            op && !preferenceFor(item)
                                                                ? "targetVersion"
                                                                : "latest",
                                                        )}
                                                    </small>
                                                    {op && !item.pinned && !preferenceFor(item) ? (
                                                        <Button
                                                            variant="outline"
                                                            className="version-pick"
                                                            onClick={openVersion}
                                                            disabled={
                                                                blocked || infoLoading || infoFailed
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
                                        <div className="primary-actions">
                                            {!op && !item.path && (
                                                <Button
                                                    variant="outline"
                                                    disabled={
                                                        blocked ||
                                                        item.pinned ||
                                                        infoLoading ||
                                                        infoFailed
                                                    }
                                                    onClick={openVersion}
                                                >
                                                    <History />
                                                    {t(
                                                        preferenceFor(item)
                                                            ? "switchSource"
                                                            : "selectVersion",
                                                    )}
                                                </Button>
                                            )}
                                            {op && (
                                                <Button
                                                    disabled={blocked || infoLoading || infoFailed}
                                                    onClick={primary}
                                                >
                                                    <Download />
                                                    {t(preferenceFor(item) ? "switchSource" : op)}
                                                </Button>
                                            )}
                                            {item.current && item.path && (
                                                <>
                                                    {!op && (
                                                        <Button
                                                            disabled={blocked}
                                                            onClick={showApplication}
                                                        >
                                                            <ExternalLink />
                                                            {t("launchApp")}
                                                        </Button>
                                                    )}
                                                    <Button
                                                        disabled={blocked}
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
                                            {((!op && item.path) || (!item.latest && op)) && (
                                                <Button
                                                    variant="outline"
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
                                                    variant="outline"
                                                    size="icon"
                                                    aria-label={t(
                                                        excluded.includes(key(item))
                                                            ? "include"
                                                            : "exclude",
                                                    )}
                                                    title={t(
                                                        excluded.includes(key(item))
                                                            ? "include"
                                                            : "exclude",
                                                    )}
                                                    disabled={!!busy}
                                                    onClick={excludeSelected}
                                                >
                                                    <UpdateEye excluded={excluded.includes(key(item))} />
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                    {preferenceFor(item) && (
                                        <small className="source-choice">
                                            {item.tap} → {preferenceFor(item)}
                                        </small>
                                    )}
                                    {((item.current && item.path) || repository) && (
                                        <div className="tabs">
                                            {(["overview", "security", "release"] as const).map(
                                                (k) => {
                                                    const i =
                                                        k === "overview"
                                                            ? 0
                                                            : k === "release"
                                                              ? 3
                                                              : 2;
                                                    if (
                                                        (k === "security" &&
                                                            (!item.current || !item.path)) ||
                                                        (k === "release" && !repository)
                                                    ) {
                                                        return null;
                                                    }
                                                    return (
                                                        <Button
                                                            key={k}
                                                            variant="ghost"
                                                            value={i}
                                                            onClick={switchPanel}
                                                            aria-pressed={panelIndex === i}
                                                        >
                                                            {t(k)}
                                                        </Button>
                                                    );
                                                },
                                            )}
                                        </div>
                                    )}
                                    <div className="reveal" key={panelIndex}>
                                        {panelIndex === 0 ? (
                                            <Overview
                                                item={item}
                                                installed={installed}
                                                lang={lang}
                                                lastCheck={lastCheck}
                                                visit={visit}
                                            />
                                        ) : panelIndex === 3 && repository ? (
                                            <React.Suspense fallback={t("loading")}>
                                                <ReleaseNotes
                                                    key={repository}
                                                    repository={repository}
                                                    lang={lang}
                                                    version={item.latest}
                                                    following={following}
                                                    toggle={toggleFollow}
                                                />
                                            </React.Suspense>
                                        ) : (
                                            <Protection key={lastCheck} id={item.id} lang={lang} />
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <p>{t("choosePackage")}</p>
                            )}
                        </Side>
                    )}
                </main>
            </div>
        </CatalogContext.Provider>
    );
}
async function startApp() {
    const root = createRoot(document.getElementById("root")!);
    const snapshot = await inventory();
    const render = (problem: string) => root.render(<App snapshot={snapshot} problem={problem} />);
    try {
        await initialize(render);
        render("");
    } catch (e) {
        render(String(e));
    }
}
void startApp();
