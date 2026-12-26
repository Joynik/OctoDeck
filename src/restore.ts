import { invoke } from "@tauri-apps/api/core";

import type { Package } from "./brew-package";
import type { Manager } from "./components/managers";
import { type Entry, forgetInventory, identity, readInventory } from "./global-inventory";
import {
    canReinstall,
    compare,
    makeSet,
    type PackageSet,
    parseSet,
    registrySource,
    type Target,
    targetKey,
} from "./package-set";
import { save, saved } from "./preferences";
import type { Job } from "./queue";

// Avoid spawning every enabled CLI at once.
async function serial<T>(items: T[], run: (item: T) => Promise<void>) {
    let index = 0;
    async function step(): Promise<void> {
        if (index < items.length) {
            await run(items[index++]);
            await step();
        }
    }
    await step();
}
export function saveSet(value: PackageSet, previousName = value.name) {
    const data = parseSet(value);
    const sets = [data, ...saved("packageSets").filter((s) => s.name !== previousName)];
    save("packageSets", sets);
    return sets;
}
export type Capture = { items: Target[]; available: Set<Manager>; python?: string };
export function snapshotTarget(manager: Manager, p: Entry): Target {
    const registry = canReinstall(manager, p);
    return {
        manager,
        id: manager === "uvx" && !p.managed ? p.name + ":local" : identity(manager, p),
        cask: false,
        version: p.current,
        source: registry ? registrySource(manager) : manager,
    };
}
export async function capture(
    ids: Manager[],
    installed: Package[] | null,
    python?: string,
    signal?: AbortSignal,
    read = readInventory,
) {
    const out: Capture = { items: [], available: new Set() };
    await serial(ids, async (manager) => {
        if (signal?.aborted) {
            return;
        }
        if (manager === "brew") {
            if (!installed) {
                return;
            }
            out.items.push(
                ...installed.map((p) => ({
                    manager,
                    id: p.id,
                    cask: p.cask,
                    version: p.current,
                    source: p.tap || (p.cask ? "homebrew/cask" : "homebrew/core"),
                })),
            );
        } else {
            try {
                const data = await read(manager, manager === "pip" ? python : undefined, false);
                if (data.notice) {
                    return;
                }
                if (manager === "pip") {
                    if (python && data.python?.selected !== python) {
                        return;
                    }
                    out.python = data.python?.selected;
                }
                out.items.push(...data.items.map((p) => snapshotTarget(manager, p)));
            } catch {
                return;
            }
        }
        out.available.add(manager);
    });
    out.items = [...new Map(out.items.map((p) => [targetKey(p), p])).values()];
    return out;
}
export function isAutomatic(s: PackageSet) {
    return (
        s.kind === "snapshot" &&
        Number.isFinite(new Date(s.created).getTime()) &&
        ["OctoDeck", "ToolAtlas"].some(
            (brand) => s.name === brand + " · " + new Date(s.created).toISOString(),
        )
    );
}
export function automaticSnapshot(data: Capture) {
    const now = Date.now();
    const name = "OctoDeck · " + new Date(now).toISOString();
    const next = makeSet(name, "snapshot", data.items);
    next.created = now;
    const previous = saved("packageSets").filter(isAutomatic).slice(0, 4);
    save("packageSets", [
        parseSet(next),
        ...previous,
        ...saved("packageSets").filter((s) => !isAutomatic(s)),
    ]);
}
export type Preview = { item: Target; command: string; python?: string; input?: string };
export async function preview(items: Target[], state: Capture) {
    const plans: Preview[] = [];
    await serial(compare(items, state.items, state.available), async ({ item, state: status }) => {
        if (status !== "absent") {
            return;
        }
        const { manager, id, cask, source } = item;
        const python = manager === "pip" ? state.python : undefined;
        try {
            if (manager === "brew") {
                const official = cask ? "homebrew/cask" : "homebrew/core";
                if (
                    source !== official &&
                    !state.items.some((p) => p.manager === "brew" && p.source === source)
                ) {
                    return;
                }
                const token = source === official ? id : source + "/" + id.split("/").at(-1);
                if (source === official && id.includes("/") && !id.startsWith(official + "/")) {
                    return;
                }
                const input = (cask ? "cask" : "brew") + ' "' + token + '"';
                const command = "brew install " + (cask ? "--cask " : "--formula ") + token;
                plans.push({ item, input, command });
            } else {
                const command = await invoke<string>("global_action", {
                    manager,
                    id,
                    python,
                    op: "install",
                    confirmed: null,
                });
                if (command) {
                    plans.push({ item, command, python });
                }
            }
        } catch {
            return;
        }
    });
    return plans;
}
export type Refresh = (manager: Manager) => Promise<void>;
export function jobs(plans: Preview[], refresh: Refresh): Job[] {
    const group = {};
    const snapshotPython = plans.find((p) => p.item.manager === "pip")?.python;
    return plans.map(({ item, command, python, input }) => {
        const { manager, id, cask } = item;
        return {
            manager,
            keys: [
                manager === "brew"
                    ? String(cask) + ":" + id
                    : JSON.stringify([manager, python, id]),
            ],
            guard: "restore",
            intents: [
                { op: "install", id, cask, source: item.source, latest: item.version, python },
            ],
            snapshotPython,
            group,
            title: command,
            attempts: 1,
            run: async () => {
                try {
                    if (manager === "brew") {
                        await invoke("tool", {
                            tool: "import",
                            input,
                            confirmed: command,
                            trace: command,
                        });
                    } else {
                        const data = await readInventory(manager, python, false);
                        if (data.items.some((p) => identity(manager, p) === id)) {
                            return;
                        }
                        await invoke("global_action", {
                            manager,
                            id,
                            python,
                            op: "install",
                            confirmed: command,
                        });
                    }
                } finally {
                    if (manager !== "brew") {
                        forgetInventory(manager, python);
                    }
                    await refresh(manager);
                }
            },
        };
    });
}
