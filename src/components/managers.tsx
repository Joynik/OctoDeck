import {
    Archive,
    Beer,
    Blocks,
    Bot,
    Box,
    Boxes,
    CircleArrowUp,
    CodeXml,
    Diamond,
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
    installed: Box,
    updates: CircleArrowUp,
    catalog: PackagePlus,
    favorites: Star,
    news: Newspaper,
};
export type View = keyof typeof views | "history";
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
    cargo: ["cargo"],
    go: ["go"],
    dart: ["dart"],
    pip: ["pip", "pipx"],
    uv: ["uv", "uvx"],
    bun: ["bun", "bunx"],
    npm: ["npm", "npx"],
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

export function groupFor(manager: Manager): Group {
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
        <img className="manager-logo" src={logos[groupFor(manager)]} alt="" />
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

export type ManagerStatus = { installed: Manager[]; running: boolean };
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
    hidden,
}: Nav & {
    active: Manager | null;
    enabled: Group[];
    dashboard: boolean;
    hidden: boolean;
    original: boolean;
    showLabels: boolean;
    brewCount: number;
}) {
    const visit = useManagerClick(choose);
    const totals = { ...counts, brew: brewCount };
    return (
        <nav
            hidden={hidden}
            className="manager-rail"
            data-labels={showLabels}
            aria-label={labels.manager[lang]}
        >
            {enabled.map((source) => {
                const members = membersFor(source, status);
                const selected = !dashboard && groupFor(manager) === source;
                const running =
                    active && groupFor(active) === source
                        ? managers[active][0] + " · " + labels.running[lang]
                        : "";
                const name =
                    source === "pip" ? "Python" : source === "uv" ? "uv" : managers[source][0];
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
                                      ? "Android"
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
        </nav>
    );
}

export function Managers({
    status,
    lang,
    manager,
    view,

    choose,
    counts,
}: Nav & { view: View }) {
    const visit = useManagerClick(choose);
    if (manager === "brew") {
        return <strong className="manager-heading">Homebrew</strong>;
    }
    return membersFor(groupFor(manager), status).map((source) => {
        const name = managers[source][0];
        return (
            <fieldset key={source} className="group-nav" aria-label={name}>
                <strong className="manager-heading">{name}</strong>
                {viewNames.map((v) => {
                    if (source === "ollama" && v === "updates") {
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
