import * as React from "react";
import { useCallback, useState } from "react";

import { bookmarked, type Entry, type Inventory, keyFor } from "@/global-inventory";
import { save, saved } from "@/preferences";

import { useTagFilter } from "./annotations";
import { type Manager, type View } from "./managers";

export function useGlobalRows(
    manager: Manager,
    view: View,
    data: Inventory | undefined,
    catalog: Entry[] | undefined,
    query: string,
) {
    const uvx = manager === "uvx";
    const ollama = manager === "ollama";
    const updates = view === "updates";
    const browse = view === "catalog";
    const [stars, setStars] = useState(() => saved("globalFavorites"));
    const [pins, setPins] = useState(() => saved("uvxPins"));
    const pinVersion = useCallback(
        (id: string, v: string) => {
            const next = pins.filter((k) => !k.startsWith(id + "="));
            if (v) {
                next.push(id + "=" + v);
            }
            save("uvxPins", next);
            setPins(next);
        },
        [pins],
    );
    const items = data?.items;
    const inventory = React.useMemo(() => {
        if (!items) {
            return [];
        }
        if (!uvx || !pins.length) {
            return items;
        }
        const versions = new Map<string, string>();
        for (const pin of pins) {
            const [name, version] = pin.split("=");
            if (!versions.has(name)) {
                versions.set(name, version);
            }
        }
        return items.map((p) => {
            if (!p.cached) {
                return p;
            }
            const v = versions.get(p.id);
            const index = v ? p.cached.indexOf(v) : -1;
            if (index < 0 || !v) {
                return p;
            }
            return Object.assign({}, p, {
                current: v,
                pinned: true,
                path: p.cached_paths?.[index] ?? p.path,
                latest: "",
                upgradable: false,
            });
        });
    }, [items, pins, uvx]);
    const installedEntries = React.useMemo(() => new Set(inventory), [inventory]);
    const updateCount = React.useMemo(
        () => inventory.filter((entry) => entry.latest).length,
        [inventory],
    );
    const favorites = view === "favorites";
    const indexed = React.useMemo(() => {
        const entries = new Map<string, Entry>();
        if (favorites || browse) {
            for (const p of inventory) {
                const k = keyFor(manager, p);
                if (!entries.has(k)) {
                    entries.set(k, p);
                }
            }
        }
        return entries;
    }, [favorites, browse, inventory, manager]);
    const tagFilter = useTagFilter();
    const { ids } = tagFilter;
    const term = query.trim().toLowerCase();
    const rows = React.useMemo(
        () =>
            (browse
                ? ollama
                    ? inventory
                    : (catalog ?? [])
                : favorites
                  ? bookmarked(manager, stars, indexed)
                  : inventory
            ).filter(
                (p) =>
                    (browse || !ids || ids.has(keyFor(manager, p))) &&
                    (!updates || p.latest) &&
                    (browse ||
                        !term ||
                        [p.id, p.name, p.detail].join(" ").toLowerCase().includes(term)),
            ),
        [
            browse,
            ollama,
            inventory,
            catalog,
            favorites,
            manager,
            stars,
            indexed,
            updates,
            term,
            ids,
        ],
    );
    const resolve = (p: Entry) => {
        const entry = browse ? (indexed.get(keyFor(manager, p)) ?? p) : p;
        return manager === "pip" && (!data?.python?.writable || data.notice || entry.id === "pip")
            ? { ...entry, managed: false, upgradable: false }
            : entry;
    };
    const star = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            e.stopPropagation();
            const key = e.currentTarget.value;
            const next = stars.includes(key) ? stars.filter((s) => s !== key) : [...stars, key];
            save("globalFavorites", next);
            setStars(next);
        },
        [stars],
    );

    const starred = React.useMemo(() => new Set(stars), [stars]);
    return { tagFilter, rows, resolve, installedEntries, updateCount, starred, star, pinVersion };
}
