import * as React from "react";
import { useCallback, useState } from "react";

import {
    applyPins,
    bookmarked,
    type Entry,
    holdKey,
    type Inventory,
    keyFor,
} from "@/global-inventory";
import { rankedPackages } from "@/package-search";
import { save, saved } from "@/preferences";

import { type Manager, type View } from "./managers";
import { useTagFilter } from "./tag-filter";

export function useGlobalRows(
    manager: Manager,
    view: View,
    data: Inventory | undefined,
    catalog: Entry[] | undefined,
    query: string,
) {
    const ollama = manager === "ollama";
    const updates = view === "updates";
    const browse = view === "catalog";
    const [stars, setStars] = useState(() => saved("globalFavorites"));
    const [holds, setHolds] = useState(() => saved("localHolds"));
    const toggleHold = useCallback(
        (entry: Entry, on: boolean) => {
            const key = holdKey(manager, entry);
            const next = saved("localHolds").filter((value) => value !== key);
            if (on) {
                next.push(key);
            }
            save("localHolds", next);
            setHolds(next);
        },
        [manager],
    );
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
        return applyPins(manager, items, pins, holds);
    }, [items, pins, manager, holds]);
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
    const tagFilter = useTagFilter(manager + ":" + view);
    const { ids } = tagFilter;
    const term = query.trim().toLowerCase();
    const rows = React.useMemo(() => {
        const scoped = (
            browse
                ? ollama
                    ? inventory
                    : (catalog ?? [])
                : favorites
                  ? bookmarked(manager, stars, indexed)
                  : inventory
        ).filter(
            (p) =>
                (browse || !ids || ids.has(keyFor(manager, p))) &&
                (view !== "pinned" || p.pinned) &&
                (!updates || p.latest),
        );
        if (!browse || ollama) {
            return rankedPackages(scoped, term);
        }
        const seen = new Set<string>();
        const unique: Entry[] = [];
        for (const item of scoped) {
            const key = keyFor(manager, item);
            if (!seen.has(key)) {
                seen.add(key);
                // The Skills catalog uses the version column for registry install counts.
                unique.push(manager === "skills" ? item : (indexed.get(key) ?? item));
            }
        }
        return rankedPackages(unique, term, true);
    }, [
        browse,
        ollama,
        inventory,
        catalog,
        favorites,
        manager,
        stars,
        indexed,
        view,
        updates,
        term,
        ids,
    ]);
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
    return {
        tagFilter,
        rows,
        resolve,
        installedEntries,
        updateCount,
        starred,
        star,
        pinVersion,
        toggleHold,
    };
}
