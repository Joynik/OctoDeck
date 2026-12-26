import { invoke } from "@tauri-apps/api/core";

import type { Manager } from "./components/managers";
import { type Entry, forgetInventory, reviewedEntry } from "./global-inventory";
import type { Job } from "./queue";

export type Preview = { item: Entry; command: string };
export function globalKey(manager: Manager, python: string | undefined, id: string) {
    return JSON.stringify([manager, python, id]);
}
export async function previewUpgrades(
    manager: Manager,
    python: string | undefined,
    selected: Entry[],
): Promise<Preview[]> {
    const lines = await invoke<string[]>("preview_global_upgrades", {
        manager,
        python,
        targets: selected.map((p) => [p.id, p.current, p.latest]),
    });
    if (lines.length !== selected.length) {
        throw Error("stale");
    }
    return selected.map((item, i) => ({ item, command: lines[i] }));
}
export function upgradeJobs(
    manager: Manager,
    python: string | undefined,
    plans: Preview[],
    invalidate: (m: Manager) => void,
    group = {},
): Job[] {
    return plans.map(({ item, command }) => ({
        manager,
        group,
        intents: [
            {
                id: item.id,
                op: "upgrade",
                current: item.digest || item.current,
                latest: item.latest,
                python,
                location: reviewedEntry(item).location,
            },
        ],
        snapshotPython: python,
        guard: "globalBatch",
        title: command,
        keys: [globalKey(manager, python, item.id)],
        run: async () => {
            try {
                await invoke("global_action", {
                    manager,
                    python,
                    id: item.id,
                    op: "upgrade",
                    confirmed: command,
                    ...reviewedEntry(item),
                });
            } finally {
                forgetInventory(manager, manager === "pip" ? python : undefined);
            }
        },
        afterGroup: () => invalidate(manager),
    }));
}
