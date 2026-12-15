import {
    Archive,
    Beer,
    Box,
    Boxes,
    CircleArrowUp,
    History,
    Newspaper,
    Package,
    PackagePlus,
    Star,
    Store,
    Terminal,
    WandSparkles,
} from "lucide-react";
import * as React from "react";
import { useCallback } from "react";

import { labels } from "@/i18n";

import { Button } from "./ui/button";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "./ui/select";

export const managers = {
    brew: ["Homebrew", Beer],
    cargo: ["Cargo", Box],
    uv: ["uv tool", Terminal],
    uvx: ["uvx", Archive],
    bun: ["Bun", Package],
    npm: ["npm", Boxes],
    npx: ["npx", Archive],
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
    history: History,
};
export type View = keyof typeof views;
function isView(v: string): v is View {
    return Object.hasOwn(views, v);
}
const viewNames = Object.keys(views).filter(isView);
export type Locale = { lang: number };
type Nav = Locale & {
    manager: Manager;
    view: View;
    busy: boolean;
    choose: (m: Manager) => void;
    go: (v: View) => void;
};
export function Managers({ lang, manager, view, busy, choose, go }: Nav) {
    const Icon = managers[manager][1];
    const visit = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const v = e.currentTarget.value;
            if (isView(v)) {
                go(v);
            }
        },
        [go],
    );
    return (
        <>
            <Select disabled={busy} value={manager} onValueChange={choose}>
                <SelectTrigger
                    className="manager"
                    title={managers[manager][0]}
                    aria-label={labels.manager[lang]}
                >
                    <Icon />
                    <SelectValue>{managers[manager][0]}</SelectValue>
                </SelectTrigger>
                <SelectContent
                    position="popper"
                    side="bottom"
                    align="start"
                    avoidCollisions={false}
                    className="manager-options"
                >
                    <SelectGroup>
                        {Object.entries(managers).map(([key, [name, SymbolIcon]]) => (
                            <SelectItem key={key} value={key}>
                                <SymbolIcon />
                                {name}
                            </SelectItem>
                        ))}
                    </SelectGroup>
                </SelectContent>
            </Select>
            {manager !== "brew" && (
                <div className="group-nav">
                    <small>{labels.globalScope[lang]}</small>
                    {viewNames.map((v) => {
                        const SymbolIcon = views[v];
                        const name =
                            labels[
                                v === "installed" && manager === "uvx"
                                    ? "uvxCache"
                                    : manager === "npx" && v === "installed"
                                      ? "npxCache"
                                      : v
                            ][lang];
                        return (
                            <Button
                                key={v}
                                title={name}
                                aria-label={name}
                                value={v}
                                onClick={visit}
                                disabled={busy}
                                aria-current={v === view ? "page" : undefined}
                                variant={v === view ? "secondary" : "ghost"}
                            >
                                <SymbolIcon />
                                <span>{name}</span>
                            </Button>
                        );
                    })}
                </div>
            )}
        </>
    );
}
