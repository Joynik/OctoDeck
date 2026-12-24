import { invoke } from "@tauri-apps/api/core";

import type { Manager } from "./components/managers";
import { InventoryCache } from "./inventory-cache";
export type Entry = {
    name: string;
    id: string;
    current: string;
    latest: string;
    detail: string;
    path: string;
    managed: boolean;
    upgradable: boolean;
    pinned?: boolean;
    origin?: string;
    cached?: string[];
    cached_paths?: string[];
};
export type Inventory = {
    items: Entry[];
    notice: string;
    python?: { paths: string[]; selected: string; writable: boolean };
};
// Cache reads only. A late response can populate its own cache entry, never another page.

const inventories = new InventoryCache<Inventory>();
const idFor = (manager: Manager, python: string | undefined, updates: boolean) =>
    JSON.stringify([manager, python, updates]);
export function cachedInventory(manager: Manager, python?: string) {
    return (
        inventories.get(idFor(manager, python, true)) ??
        inventories.get(idFor(manager, python, false))
    );
}
export function readInventory(manager: Manager, python: string | undefined, updates: boolean) {
    return inventories.read(idFor(manager, python, updates), () =>
        invoke("inventory_global", { manager, python, updates }),
    );
}
export function forgetInventory(manager: Manager, python?: string) {
    for (const updates of [false, true]) {
        inventories.invalidate(idFor(manager, python, updates));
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
