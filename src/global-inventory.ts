import { invoke } from "@tauri-apps/api/core";
import { useMemo, useSyncExternalStore } from "react";

import type { Manager } from "./components/managers";
import { monitor, pruneHealth } from "./health";
import { InventoryCache } from "./inventory-cache";
import { missingPython, pages, positions } from "./navigation-cache";
export type Entry = {
    name: string;
    id: string;
    current: string;
    latest: string;
    detail: string;
    summary?: string;
    digest?: string;
    path: string;
    managed: boolean;
    upgradable: boolean;
    held?: boolean;
    protected?: boolean;
    pinned?: boolean;
    origin?: string;
    cached?: string[];
    cached_paths?: string[];
};
export function reviewedEntry(p: Entry) {
    return {
        versions: [p.digest || p.current, p.latest],
        location: [p.path ?? "", p.origin ?? "", p.detail ?? ""],
    };
}
export type Inventory = {
    items: Entry[];
    notice: string;
    python?: { paths: string[]; selected: string; writable: boolean };
};
// A check can finish after its page unmounts. Reuse it only for the same installed revisions.
let skillCheck: Map<string, boolean> | undefined;
const listeners = new Set<() => void>();
const skillKey = (entry: Entry) =>
    JSON.stringify([entry.id, entry.current, entry.detail, entry.path]);
export function recordSkillCheck(items?: Entry[], output = "") {
    skillCheck =
        items &&
        new Map(items.map((p) => [skillKey(p), output.includes("↑ " + p.id + " has an update")]));
    for (const notify of listeners) {
        notify();
    }
}
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
const latestCheck = () => skillCheck;
export function useSkillCheck(inventory?: Inventory) {
    const check = useSyncExternalStore(subscribe, latestCheck);
    return useMemo(() => {
        if (
            !inventory ||
            !check ||
            check.size !== inventory.items.length ||
            !inventory.items.every((p) => check.has(skillKey(p)))
        ) {
            return undefined;
        }
        return {
            ...inventory,
            items: inventory.items.map((p) => ({
                ...p,
                latest: check.get(skillKey(p)) ? "↑" : "",
            })),
        };
    }, [inventory, check]);
}
// Cache reads only. A late response can populate its own cache entry, never another page.

const inventories = new InventoryCache<Inventory>();
let discoveredPython: string[] = [];
let discovery = 0;
export function useInventoryRevision() {
    return useSyncExternalStore(inventories.subscribe, inventories.version, inventories.version);
}
const idFor = (manager: Manager, python: string | undefined, updates: boolean) =>
    JSON.stringify([manager, python, updates]);
const backgroundListeners = new Set<(key: string, data: Inventory) => void>();
export function onBackgroundInventory(
    manager: Manager,
    python: string | undefined,
    receive: (data: Inventory) => void,
) {
    const key = idFor(manager, python, true);
    const listener = (id: string, data: Inventory) => {
        if (id === key) {
            receive(data);
        }
    };
    backgroundListeners.add(listener);
    return () => {
        backgroundListeners.delete(listener);
    };
}
export function publishBackgroundInventory(
    manager: Manager,
    python: string | undefined,
    data: Inventory,
    updates = true,
) {
    const key = idFor(manager, python, true);
    if (data.notice || inventories.get(idFor(manager, python, updates)) !== data) {
        return false;
    }
    for (const listener of backgroundListeners) {
        listener(key, data);
    }
    return true;
}
export function cachedInventory(manager: Manager, python?: string) {
    return (
        inventories.get(idFor(manager, python, true)) ??
        inventories.get(idFor(manager, python, false))
    );
}
export function readInventory(manager: Manager, python: string | undefined, updates: boolean) {
    // Notify health subscribers only once the new inventory is visible to them.
    let complete: ReturnType<typeof monitor> | undefined;
    let generation = 0;
    const request = inventories.read(
        idFor(manager, python, updates),
        async () => {
            if (manager === "pip") {
                generation = ++discovery;
            }
            complete = monitor(manager, python);
            return invoke<Inventory>("inventory_global", { manager, python, updates });
        },
        (data) => !data.notice,
    );
    if (complete) {
        const finish = complete;
        void request.then(
            (data) => {
                if (
                    manager === "pip" &&
                    generation === discovery &&
                    data.python?.paths &&
                    inventories.get(idFor(manager, python, updates)) === data
                ) {
                    // A custom interpreter may be valid even if automatic discovery never listed it.
                    const missing = missingPython(discoveredPython, [
                        ...data.python.paths,
                        data.python.selected,
                    ]);
                    discoveredPython = data.python.paths;
                    inventories.prune(missing);
                    positions.prune(missing);
                    pages.prune(missing);
                    pruneHealth(missing);
                }
                return finish(data.notice);
            },
            (error) => finish(String(error)),
        );
    }
    return request;
}
export function forgetInventory(manager: Manager, python?: string) {
    if (manager === "skills") {
        recordSkillCheck();
    }
    const paths = new Set([python]);
    if (manager === "pip") {
        paths.add(undefined);
        paths.add(python ?? cachedInventory("pip")?.python?.selected);
    }
    for (const path of paths) {
        for (const updates of [false, true]) {
            inventories.invalidate(idFor(manager, path, updates));
        }
    }
}
export function identity(m: Manager, p: Entry) {
    if (m === "npx" || m === "bunx") {
        return p.name;
    }
    if (m === "skills" && !p.id.startsWith("https://") && p.detail.split("/").length === 2) {
        return "https://skills.sh/" + p.detail + "/" + p.id;
    }
    return p.id;
}
export const keyFor = (m: Manager, p: Entry) => m + ":" + identity(m, p);
export function bookmarked(m: Manager, stars: string[], items: Map<string, Entry>): Entry[] {
    return stars
        .filter((k) => k.startsWith(m + ":"))
        .map((k) => {
            const id = k.slice(m.length + 1);
            return (
                items.get(k) ?? {
                    id,
                    name: m === "skills" ? (id.split("/").at(-1) ?? id) : id,
                    current: "",
                    latest: "",
                    path: "",
                    detail: m === "skills" ? id.split("/").slice(3, 5).join("/") : "",
                    managed: m !== "skills" || id.startsWith("https://skills.sh/"),
                    upgradable: false,
                }
            );
        });
}
export function matchesEntry(p: Entry, term: string) {
    return [p.id, p.name, p.detail].join(" ").toLowerCase().includes(term);
}

function environmentId(path = "") {
    const directory = path.slice(0, path.lastIndexOf("/") + 1);
    let hash = 2166136261;
    for (const char of directory) {
        hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    }
    return hash.toString(36);
}
export const holdKey = (manager: Manager, p: Entry) =>
    JSON.stringify([keyFor(manager, p), manager === "pip" ? environmentId(p.path) : ""]);
export function applyPins(manager: Manager, items: Entry[], pins: string[], holds: string[] = []) {
    if (manager !== "uvx" && manager !== "npx") {
        if (!holds.length && manager !== "rustup") {
            return items;
        }
        const keys = new Set(holds);
        return items.map((p) => {
            const held = keys.has(holdKey(manager, p));
            const protectedTool = manager === "rustup" && !!p.pinned;
            if (!held && !protectedTool) {
                return p;
            }
            return {
                ...p,
                protected: protectedTool,
                held,
                pinned: held || (!!p.pinned && !protectedTool),
                latest: held ? "" : p.latest,
                upgradable: !held && p.upgradable,
            };
        });
    }
    if (manager !== "uvx" || !pins.length) {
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
}
