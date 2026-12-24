import {
    AppWindow,
    Box,
    Boxes,
    BrushCleaning,
    CalendarDays,
    ChartNoAxesColumn,
    CircleArrowUp,
    Clock3,
    FileText,
    GitBranch,
    LayoutGrid,
    Newspaper,
    PackagePlus,
    Server,
    Star,
    Stethoscope,
} from "lucide-react";
import * as React from "react";

import { labels } from "@/i18n";
import { tools } from "@/operation-types";

import { Button } from "./ui/button";
export const pages = [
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
    "macApps",
] as const;
const navIcons = {
    macApps: AppWindow,
    installed: Box,
    updates: CircleArrowUp,
    all: Boxes,
    taps: GitBranch,
    services: Server,
    adopt: PackagePlus,
    bundle: FileText,
    clean: BrushCleaning,
    diagnostics: Stethoscope,

    favorites: Star,
    categories: LayoutGrid,
    charts: ChartNoAxesColumn,
    recent: Clock3,
    news: Newspaper,
    changes: CalendarDays,
} satisfies Record<Exclude<(typeof pages)[number], "history">, typeof Box>;

export function BrewSidebar({
    lang,
    tab,
    hidden,
    counts,
    switchTab,
}: {
    lang: number;
    tab: number;
    hidden: string[];
    counts: (number | null)[];
    switchTab: React.MouseEventHandler<HTMLButtonElement>;
}) {
    const t = (key: keyof typeof labels) => labels[key][lang];
    return (
        [
            ["brewCatalog", [11, 12, 13, 2]],
            ["library", [0, 1, 10, 14]],
            ["manageGroup", [3, 4, 16]],
            ["toolGroup", [6, 7, 8, 15]],
        ] as const
    ).map(([name, indices]) => {
        const visible = indices.filter((i) => !hidden.includes(pages[i]));
        return (
            visible.length > 0 && (
                <div key={name} className="group-nav">
                    <small>{t(name)}</small>
                    {visible.map((i) => {
                        const Icon = navIcons[pages[i]];
                        return (
                            <Button
                                title={t(pages[i])}
                                aria-label={t(pages[i])}
                                key={i}
                                variant={
                                    tab === i || (tab === 5 && i === 16) ? "secondary" : "ghost"
                                }
                                aria-current={
                                    tab === i || (tab === 5 && i === 16) ? "page" : undefined
                                }
                                value={i}
                                onClick={switchTab}
                            >
                                <Icon />
                                <span>{t(pages[i])}</span>
                                <small className={i === 1 && counts[1] ? "counter" : ""}>
                                    {counts[i]}
                                </small>
                            </Button>
                        );
                    })}
                </div>
            )
        );
    });
}
