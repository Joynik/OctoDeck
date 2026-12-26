import type { Manager } from "./components/managers";
import { commands, manualCommand } from "./manual";

export type Target = {
    manager: Manager;
    id: string;
    cask: boolean;
    version: string;
    source: string;
};
export type PackageSet = {
    format: 1;
    name: string;
    kind: "snapshot" | "collection";
    created: number;
    items: Target[];
};
export const targetKey = (p: Target) => JSON.stringify([p.manager, p.cask, p.id]);
export function makeSet(name: string, kind: PackageSet["kind"], items: Target[]): PackageSet {
    return { format: 1, name: name.trim(), kind, created: Date.now(), items };
}
function text(v: unknown, max = 512) {
    return typeof v === "string" && v.length <= max && !/\p{Cc}/u.test(v);
}
export function registrySource(manager: Manager) {
    return ["go", "pip", "pipx", "dart", "uv", "cargo", "npm", "pnpm"].includes(manager)
        ? manager + ":registry"
        : manager;
}
export function canReinstall(
    manager: Manager,
    item: { id: string; name: string; upgradable: boolean },
) {
    return (
        registrySource(manager) === manager ||
        (item.upgradable && (manager !== "pipx" || item.id === item.name))
    );
}
function valid(p: Target) {
    if (
        !p ||
        typeof p !== "object" ||
        Object.keys(p).length !== 5 ||
        typeof p.manager !== "string" ||
        !Object.hasOwn(commands, p.manager) ||
        !text(p.version) ||
        !text(p.source) ||
        !text(p.id) ||
        !p.id ||
        typeof p.cask !== "boolean" ||
        (p.cask && p.manager !== "brew")
    ) {
        return false;
    }
    if (p.manager === "brew") {
        return (
            /^(?:[a-z0-9][\w.-]*\/[a-z0-9][\w.-]*\/)?[a-z0-9][\w.+@-]*$/iu.test(p.id) &&
            (!p.id.includes("/") || p.id.startsWith(p.source + "/")) &&
            !p.id.endsWith(".rb") &&
            !p.id.includes("..") &&
            /^[\w.-]+\/[\w.-]+$/u.test(p.source)
        );
    }
    return p.source === p.manager || p.source === registrySource(p.manager);
}
export function parseSet(raw: unknown): PackageSet {
    const set = raw as PackageSet;
    if (
        !set ||
        typeof set !== "object" ||
        Object.keys(set).length !== 5 ||
        set.format !== 1 ||
        !["snapshot", "collection"].includes(set.kind) ||
        !Number.isSafeInteger(set.created) ||
        !text(set.name, 96) ||
        !set.name.trim() ||
        !Array.isArray(set.items) ||
        set.items.length > 20000 ||
        !set.items.every(valid) ||
        new Set(set.items.map(targetKey)).size !== set.items.length
    ) {
        throw new Error("OctoDeck JSON");
    }
    if (set.items.some((p) => p.manager === "uvx" && p.id.includes(":/"))) {
        const items = new Map<string, Target>();
        for (const row of set.items) {
            const p =
                row.manager === "uvx" && row.id.includes(":/")
                    ? { ...row, id: row.id.split(":/")[0] + ":local" }
                    : row;
            items.set(targetKey(p), p);
        }
        return { ...set, items: [...items.values()] };
    }
    return set;
}
export function compare(items: Target[], current: Target[], available: Set<Manager>) {
    const index = new Map(current.map((p) => [targetKey(p), p]));
    return items.map((item) => {
        const local = index.get(targetKey(item));
        const command =
            item.manager !== "brew" && item.source !== registrySource(item.manager)
                ? ""
                : manualCommand(item.manager, item.id, item.cask);
        const state = !available.has(item.manager)
            ? "unsupported"
            : local
              ? item.source !== local.source
                  ? "differentSource"
                  : item.version && item.version !== local.version
                    ? "differentVersion"
                    : "installed"
              : command && item.manager !== "mas"
                ? "absent"
                : "unsupported";
        return { item, local, command, state } as const;
    });
}
