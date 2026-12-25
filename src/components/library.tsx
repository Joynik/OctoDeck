import { BellMinus, BellPlus, Star } from "lucide-react";
import * as React from "react";

import { key, type Package } from "@/brew-package";
import { cachedInventory, keyFor } from "@/global-inventory";
import { labels } from "@/i18n";
import { saved } from "@/preferences";

import { type Manager, ManagerIcon, managers } from "./managers";
import { Button } from "./ui/button";
import { PageHeader } from "./ui/page-header";

export function Watch({
    id,
    lang,
    following,
    toggle,
}: {
    id: string;
    lang: number;
    following: string[];
    toggle: (id: string) => void;
}) {
    const active = following.includes(id);
    const flip = React.useCallback(() => toggle(id), [id, toggle]);
    const label = labels[active ? "unsubscribe" : "subscribe"][lang];
    return (
        <Button
            variant="ghost"
            size="icon"
            title={label}
            aria-label={label}
            aria-pressed={active}
            onClick={flip}
        >
            {active ? <BellMinus /> : <BellPlus />}
        </Button>
    );
}
export function Library({
    packages,
    lang,
    watch,
    remove,
    python,
}: {
    packages: Package[];
    lang: number;
    watch?: string[];
    remove: (id: string) => void;
    python?: string;
}) {
    const ids = watch ?? [
        ...saved("favorites").map((id) => "brew:" + id),
        ...saved("globalFavorites"),
    ];
    const drop = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => remove(e.currentTarget.value),
        [remove],
    );
    const index = React.useMemo(() => {
        const rows = new Map<string, { name: string; current: string; latest: string }>();
        for (const p of packages) {
            rows.set("brew:" + key(p), p);
        }
        for (const m of Object.keys(managers) as Manager[]) {
            for (const p of cachedInventory(m, m === "pip" ? python : undefined)?.items ?? []) {
                rows.set(keyFor(m, p), p);
            }
        }
        return rows;
    }, [packages, python]);
    const list = ids.map((id) => {
        const m = id.slice(0, id.indexOf(":")) as Manager;
        if (!Object.hasOwn(managers, m)) {
            return null;
        }
        const entry = index.get(id);
        const name = entry?.name ?? id.slice(m.length + 1).replace(/^(true|false):/u, "");
        const label = labels[watch ? "unsubscribe" : "favorites"][lang] + " · " + name;
        return (
            <div className="library-row" key={id}>
                <ManagerIcon manager={m} original={!saved("managerIcons")} />
                <div className="row-copy">
                    <b>{name}</b>
                    <small>{managers[m][0]}</small>
                </div>
                <span>{entry?.current}</span>
                {entry?.latest && entry.latest !== entry.current && <strong>{entry.latest}</strong>}
                <Button
                    variant="ghost"
                    size="icon"
                    value={id}
                    aria-label={label}
                    title={label}
                    aria-pressed
                    onClick={drop}
                >
                    {watch ? <BellMinus /> : <Star />}
                </Button>
            </div>
        );
    });
    return watch ? (
        <>{list}</>
    ) : (
        <section className="news">
            <PageHeader title={labels.sharedStars[lang]} count={ids.length} />
            {ids.length ? list : <p>{labels.empty[lang]}</p>}
        </section>
    );
}
