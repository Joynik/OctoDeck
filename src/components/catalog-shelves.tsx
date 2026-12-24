import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { labels } from "@/i18n";

import { Button } from "./ui/button";

type Shelf = "charts" | "recent" | "changes";
type Feed = Record<string, string>;
async function readShelf(key: Shelf, kind: number) {
    if (key === "changes") {
        const data = await invoke<{ rows: { modified: number; name: string; cask: boolean }[] }>(
            "receipt_changes",
        );
        return [
            ...new Set(
                data.rows
                    .filter((r) => !kind || r.cask === (kind === 2))
                    .toSorted((a, b) => b.modified - a.modified)
                    .map((r) => r.name),
            ),
        ].slice(0, 3);
    }
    const recent = key === "recent";
    const since = recent ? new Date(Date.now() - 30 * 86400000).toISOString() : null;
    const sources = recent || kind === 2 ? [true] : kind === 1 ? [false] : [true, false];
    const feeds = await Promise.all(
        sources.map(async (cask) =>
            Object.entries(await invoke<Feed>("discovery", { days: recent ? 0 : 30, cask, since })),
        ),
    );
    return feeds
        .flat()
        .toSorted((a, b) => (recent ? b[1].localeCompare(a[1]) : Number(b[1]) - Number(a[1])))
        .slice(0, 3)
        .map(([id]) => id);
}
function ShelfRow({
    name,
    kind,
    lang,
    visit,
}: {
    name: Shelf;
    kind: number;
    lang: number;
    visit: React.MouseEventHandler<HTMLButtonElement>;
}) {
    const [text, set] = React.useState<string>();
    React.useEffect(() => {
        let active = true;
        void readShelf(name, kind)
            .then((rows) => active && set(rows.join(" · ") || labels.empty[lang]))
            .catch(() => active && set(labels.offlineFeed[lang]));
        return () => {
            active = false;
        };
    }, [name, kind, lang]);
    return (
        <Button
            className="w-full justify-start"
            variant="ghost"
            value={{ charts: 12, recent: 13, changes: 15 }[name]}
            onClick={visit}
        >
            <strong>{labels[name][lang]}</strong>
            <span className="truncate">{text ?? labels.loading[lang]}</span>
        </Button>
    );
}
export function CatalogShelves({
    kind,
    lang,
    visit,
    hidden,
}: {
    kind: number;
    lang: number;
    visit: React.MouseEventHandler<HTMLButtonElement>;
    hidden: string[];
}) {
    const [open, set] = React.useState(false);
    const toggle = React.useCallback(
        (e: React.SyntheticEvent<HTMLDetailsElement>) => set(e.currentTarget.open),
        [],
    );
    const visible = (["charts", "recent", "changes"] as const).filter(
        (k) => !hidden.includes(k) && !(kind === 1 && k === "recent"),
    );
    return visible.length ? (
        <details className="mx-3 my-2" onToggle={toggle}>
            <summary>{labels.overview[lang]}</summary>
            {open &&
                visible.map((k) => (
                    <ShelfRow key={k + kind} name={k} lang={lang} kind={kind} visit={visit} />
                ))}
        </details>
    ) : null;
}
