import {
    AppWindow,
    Archive,
    Beer,
    Blocks,
    Bot,
    Box,
    Boxes,
    CircleArrowUp,
    CodeXml,
    Diamond,
    History,
    LayoutDashboard,
    LoaderCircle,
    Newspaper,
    Package,
    PackagePlus,
    Smartphone,
    Star,
    Store,
    Terminal,
    WandSparkles,
    Wrench,
} from "lucide-react";
import * as React from "react";

import { labels } from "@/i18n";

import { Button } from "./ui/button";

export const managers = {
    brew: ["Homebrew", Beer],
    cargo: ["Cargo", Box],
    rustup: ["rustup", Wrench],
    go: ["Go", CodeXml],
    dart: ["Dart", Diamond],
    pip: ["pip", Boxes],
    pipx: ["pipx", Terminal],
    uv: ["uv tool", Terminal],
    uvx: ["uvx", Archive],
    bun: ["Bun", Package],
    bunx: ["bunx", Archive],
    npm: ["npm", Boxes],
    npx: ["npx", Archive],
    pnpm: ["pnpm", Blocks],
    mise: ["mise", Wrench],
    android: ["Android SDK", Smartphone],
    ollama: ["Ollama", Bot],
    mas: ["Mac App Store", Store],
    skills: ["skills.sh", WandSparkles],
} as const;
export type Manager = keyof typeof managers;
const views = {
    macApps: AppWindow,
    installed: Box,
    updates: CircleArrowUp,
    catalog: PackagePlus,
    favorites: Star,
    news: Newspaper,
};
export type View = keyof typeof views | "history" | "pinned";
export function viewLabel(manager: Manager, view: View) {
    if (manager === "ollama") {
        if (view === "installed") {
            return "localModels";
        }
        if (view === "catalog") {
            return "downloadModel";
        }
    }
    if (view === "installed") {
        if (manager === "uvx") {
            return "uvxCache";
        }
        if (manager === "npx") {
            return "npxCache";
        }
        if (manager === "bunx") {
            return "bunxCache";
        }
    }
    return view;
}
const viewNames = Object.keys(views) as (keyof typeof views)[];
export type Locale = { lang: number };
type Counts = Partial<Record<Manager, number>>;
type Nav = Locale & {
    status: ManagerStatus;
    manager: Manager;
    counts: Counts;
    choose: (m: Manager, view: View) => void;
};

export const groups = {
    brew: ["brew"],
    cargo: ["cargo", "rustup"],
    go: ["go"],
    dart: ["dart"],
    pip: ["pip", "pipx"],
    uv: ["uv", "uvx"],
    npm: ["npm", "npx"],
    bun: ["bun", "bunx"],
    pnpm: ["pnpm"],
    mise: ["mise"],
    android: ["android"],
    ollama: ["ollama"],
    mas: ["mas"],
    skills: ["skills"],
} as const satisfies Record<string, readonly Manager[]>;
export type Group = keyof typeof groups;
export const sources = Object.keys(groups) as Group[];
const logos = {
    brew: new URL("../assets/managers/brew.svg", import.meta.url).href,
    go: new URL("../assets/managers/go.svg", import.meta.url).href,
    dart: new URL("../assets/managers/dart.svg", import.meta.url).href,
    cargo: new URL("../assets/managers/cargo.png", import.meta.url).href,
    pip: new URL("../assets/managers/python.png", import.meta.url).href,
    uv: new URL("../assets/managers/uv.svg", import.meta.url).href,
    bun: new URL("../assets/managers/bun.svg", import.meta.url).href,
    npm: new URL("../assets/managers/npm.svg", import.meta.url).href,
    pnpm: new URL("../assets/managers/pnpm.png", import.meta.url).href,
    mise: new URL("../assets/managers/mise.svg", import.meta.url).href,
    android: new URL("../assets/managers/android.png", import.meta.url).href,
    ollama: new URL("../assets/managers/ollama.png", import.meta.url).href,
    mas: new URL("../assets/managers/mas.png", import.meta.url).href,
    skills: new URL("../assets/managers/skills.png", import.meta.url).href,
};

const families: Partial<Record<Group, Group>> = {
    uv: "pip",
    bun: "npm",
    pnpm: "npm",
    dart: "android",
};
export function ecosystem(group: Group) {
    return families[group] ?? group;
}
export function ecosystems(enabled: Group[]) {
    return [...new Set(enabled.map(ecosystem))];
}
export function orderedGroups(enabled: Group[], order: string[]) {
    const rank = (key: Group) => {
        const index = order.indexOf(ecosystem(key));
        return index < 0 ? order.length : index;
    };
    return enabled.toSorted((a, b) => rank(a) - rank(b));
}
export function ecosystemName(key: Group) {
    switch (key) {
        case "pip":
            return "Python";
        case "npm":
            return "JavaScript";
        case "cargo":
            return "Rust";
        case "android":
            return "Mobile Development";
        default:
            return managers[key][0];
    }
}
export function ecosystemMembers(source: Group, enabled: Group[], status: ManagerStatus) {
    return enabled.filter((g) => ecosystem(g) === source).flatMap((g) => membersFor(g, status));
}

export function sidebarKey(group: Group, key: string) {
    return group === "brew" ? key : group + ":" + key;
}
export function groupFor(manager: Manager): Group {
    if (manager === "rustup") {
        return "cargo";
    }
    if (manager === "pipx") {
        return "pip";
    }
    if (manager === "bunx") {
        return "bun";
    }
    return manager === "uvx" ? "uv" : manager === "npx" ? "npm" : manager;
}

export function ManagerIcon({ manager, original }: { manager: Manager; original: boolean }) {
    const Icon = managers[manager][1];
    return original ? (
        <img className="manager-logo" data-brand={manager} src={logos[groupFor(manager)]} alt="" />
    ) : (
        <Icon />
    );
}

function useManagerClick(choose: Nav["choose"]) {
    return React.useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            const { value, dataset } = event.currentTarget;
            const view = viewNames.find((v) => v === dataset.view);
            if (view && Object.hasOwn(managers, value)) {
                choose(value as Manager, view);
            }
        },
        [choose],
    );
}

export function enabledGroups(saved: string[]): Group[] {
    const enabled = sources.filter((source) => saved.includes(source));
    return enabled.length ? enabled : ["brew", "mas"];
}

export type ManagerStatus = {
    partial?: boolean;
    installed: Manager[];
    running: boolean;
    invalidPaths?: Manager[];
};
export function membersFor(group: Group, status: ManagerStatus): Manager[] {
    return groups[group].filter((m) => status.installed.includes(m));
}

export type ManagerOffer = { manager: Manager; package: string; version: string; command: string };
export function providerKey(offer: ManagerOffer) {
    return String(offer.command.includes("--cask")) + ":" + offer.package;
}
export function ManagerRail({
    status,
    enabled,
    showLabels,
    brewCount,
    lang,
    manager,
    choose,
    counts,
    active,
    original,
    dashboard,
    shared,
    openNews,
    openStars,
    openDashboard,
    toggleHistory,
    hidden,
}: Nav & {
    active: Manager | null;
    enabled: Group[];
    dashboard: boolean;
    shared: string;
    openNews: () => void;
    openStars: () => void;
    openDashboard: () => void;
    toggleHistory: () => void;
    hidden: boolean;
    original: boolean;
    showLabels: boolean;
    brewCount: number;
}) {
    const visit = useManagerClick(choose);
    const shortcut = (
        name: "dashboard" | "history" | "news" | "sharedStars",
        Icon: typeof History,
        selected: boolean,
        onClick: () => void,
    ) => {
        const title = labels[name][lang];
        return (
            <div className="manager-item" data-shortcut={name}>
                <Button
                    variant="ghost"
                    title={title}
                    aria-label={title}
                    aria-pressed={selected}
                    onClick={onClick}
                >
                    <Icon />
                    {showLabels &&
                        (name === "sharedStars" ? ["Stars", "Избр.", "Обране"][lang] : title)}
                </Button>
            </div>
        );
    };
    const totals = { ...counts, brew: brewCount };
    return (
        <nav
            hidden={hidden}
            className="manager-rail"
            data-labels={showLabels}
            aria-label={labels.manager[lang]}
        >
            {shortcut("dashboard", LayoutDashboard, dashboard, openDashboard)}
            <div className="manager-scroll">
                {ecosystems(enabled).map((source) => {
                    const members = ecosystemMembers(source, enabled, status);
                    const selected = !dashboard && !shared && members.includes(manager);
                    const running =
                        active && members.includes(active)
                            ? managers[active][0] + " · " + labels.running[lang]
                            : "";
                    const name = ecosystemName(source);
                    const total = members.reduce((sum, m) => sum + (totals[m] ?? 0), 0);
                    const target =
                        selected && totals[manager] ? manager : members.find((m) => totals[m]);
                    const hint = members
                        .filter((m) => totals[m])
                        .map((m) => managers[m][0] + ": " + totals[m])
                        .join(", ");
                    return (
                        <div className="manager-item" key={source}>
                            <Button
                                variant="ghost"
                                title={running || name}
                                aria-busy={!!running}
                                aria-label={name}
                                aria-pressed={selected}

                                value={members[0]}
                                data-view="installed"
                                onClick={visit}
                            >
                                <ManagerIcon manager={source} original={original} />
                                {showLabels &&
                                    (source === "mas"
                                        ? "App Store"
                                        : source === "android"
                                          ? "Mobile"
                                          : source === "npm"
                                            ? "JS"
                                            : name)}
                            </Button>
                            {running && (
                                <output className="manager-running" aria-label={running}>
                                    <LoaderCircle className="animate-spin" />
                                </output>
                            )}
                            {target && (
                                <Button
                                    variant="ghost"
                                    className="manager-count"

                                    title={labels.updates[lang] + " · " + hint}
                                    aria-label={labels.updates[lang] + " · " + hint}
                                    value={target}
                                    data-view="updates"
                                    onClick={visit}
                                >
                                    {total}
                                </Button>
                            )}
                        </div>
                    );
                })}
            </div>
            {shortcut("history", History, shared === "history", toggleHistory)}
            {shortcut("sharedStars", Star, shared === "stars", openStars)}
            {shortcut("news", Newspaper, shared === "news", openNews)}
        </nav>
    );
}

export function Managers({
    hidden,
    status,
    lang,
    manager,
    view,
    enabled,
    choose,
    counts,
}: Nav & { hidden: string[]; view: View; enabled: Group[] }) {
    const visit = useManagerClick(choose);
    if (manager === "brew") {
        return <strong className="manager-heading">Homebrew</strong>;
    }
    return ecosystemMembers(ecosystem(groupFor(manager)), enabled, status).map((source) => {
        const name = managers[source][0];
        return (
            <fieldset key={source} className="group-nav" aria-label={name}>
                <strong className="manager-heading">{name}</strong>
                {viewNames.map((v) => {
                    if (
                        v === "news" ||
                        (v === "macApps" && source !== "mas") ||
                        hidden.includes(sidebarKey(groupFor(source), v)) ||
                        (source === "ollama" && v === "catalog")
                    ) {
                        return null;
                    }
                    const Icon = views[v];
                    const label = labels[viewLabel(source, v)][lang];
                    const current = manager === source && view === v;
                    return (
                        <Button
                            key={v}
                            title={name + " · " + label}
                            aria-label={name + " · " + label}

                            aria-current={current ? "page" : undefined}
                            variant={current ? "secondary" : "ghost"}
                            value={source}
                            data-view={v}
                            onClick={visit}
                        >
                            <Icon />
                            <span>{label}</span>
                            {v === "updates" && !!counts[source] && (
                                <small className="counter">{counts[source]}</small>
                            )}
                        </Button>
                    );
                })}
            </fieldset>
        );
    });
}
