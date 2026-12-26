import { BellMinus, BellPlus } from "lucide-react";
import * as React from "react";

import { key, type Package } from "@/brew-package";
import { cachedInventory, keyFor, useInventoryRevision } from "@/global-inventory";
import { labels } from "@/i18n";
import { saved } from "@/preferences";

import Choice from "./choice";
import { type Manager, managers } from "./managers";
import { Button } from "./ui/button";
import { FavoriteButton } from "./ui/package-tools";
import { PageHeader } from "./ui/page-header";
import { EmptyState, ItemName } from "./ui/selection";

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
    const favorites = saved("favorites"),
        globalFavorites = saved("globalFavorites");
    const ids = React.useMemo(
        () => watch ?? [...favorites.map((id) => "brew:" + id), ...globalFavorites],
        [watch, favorites, globalFavorites],
    );
    const drop = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => remove(e.currentTarget.value),
        [remove],
    );
    const revision = useInventoryRevision();
    const index = React.useMemo(() => {
        const rows = new Map<string, { name: string; current: string; latest: string }>();
        const wanted = new Set(ids);
        for (const p of packages) {
            const id = "brew:" + key(p);
            if (wanted.has(id)) {
                rows.set(id, p);
            }
        }
        for (const m of Object.keys(managers) as Manager[]) {
            for (const p of cachedInventory(m, m === "pip" ? python : undefined)?.items ?? []) {
                const id = keyFor(m, p);
                if (wanted.has(id)) {
                    rows.set(id, p);
                }
            }
        }
        return { rows, revision };
    }, [packages, python, revision, ids]);
    const [source, setSource] = React.useState("");
    const sources = React.useMemo(
        () => [
            "",
            ...(Object.keys(managers) as Manager[]).filter((m) =>
                ids.some((id) => id.startsWith(m + ":")),
            ),
        ],
        [ids],
    );
    const options = React.useMemo(
        () => sources.map((m) => (m ? managers[m as Manager][0] : labels.source[lang])),
        [sources, lang],
    );
    const choose = React.useCallback((i: number) => setSource(sources[i]), [sources]);
    const selected = Math.max(0, sources.indexOf(source));
    const visible = selected ? ids.filter((id) => id.startsWith(source + ":")) : ids;
    const list = visible.map((id) => {
        const m = id.slice(0, id.indexOf(":")) as Manager;
        if (!Object.hasOwn(managers, m)) {
            return null;
        }
        const entry = index.rows.get(id);
        const name = entry?.name ?? id.slice(m.length + 1).replace(/^(true|false):/u, "");
        const label = labels[watch ? "unsubscribe" : "unfavorite"][lang] + " · " + name;
        return (
            <div className="library-row" key={id}>
                <ItemName
                    manager={m}
                    original={!saved("managerIcons")}
                    name={name}
                    source={managers[m][0]}
                />
                <span>{entry?.current}</span>
                {entry?.latest && entry.latest !== entry.current && <strong>{entry.latest}</strong>}
                {watch ? (
                    <Button
                        variant="ghost"
                        size="icon"

                        value={id}
                        aria-label={label}
                        title={label}
                        aria-pressed
                        onClick={drop}
                    >
                        <BellMinus />
                    </Button>
                ) : (
                    <FavoriteButton lang={lang} active value={id} name={name} onClick={drop} />
                )}
            </div>
        );
    });
    return watch ? (
        <>{list}</>
    ) : (
        <section className="news">
            <PageHeader title={labels.sharedStars[lang]} count={visible.length}>
                <Choice
                    label={labels.manager[lang]}
                    options={options}
                    value={selected}
                    change={choose}
                />
            </PageHeader>
            {ids.length ? list : <EmptyState>{labels.empty[lang]}</EmptyState>}
        </section>
    );
}
