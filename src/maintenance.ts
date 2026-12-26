import { invoke } from "@tauri-apps/api/core";

import { brewTargets, type Outcome, previewBrew } from "./brew-batch";
import { key, type Package } from "./brew-package";
import type { Manager } from "./components/managers";
import {
    applyPins,
    cachedInventory,
    type Entry,
    forgetInventory,
    readInventory,
    reviewedEntry,
} from "./global-inventory";
import { makeSet, parseSet, registrySource } from "./package-set";
import { saved } from "./preferences";
import type { Job } from "./queue";
import { capture, jobs, preview, type Refresh } from "./restore";
import type { Checkpoint } from "./resume";
import { globalKey, previewUpgrades, upgradeJobs } from "./update-plans";

export type Candidate = {
    manager: Manager;
    key: string;
    name: string;
    current: string;
    latest: string;
    source: string;
    brew?: Package;
    entry?: Entry;
    python?: string;
};
export function candidates(
    ids: Manager[],
    brew: Package[],
    reserved: Set<string>,
    python?: string,
) {
    const result: Candidate[] = [];
    for (const p of brew) {
        if (!reserved.has(key(p)) && p.outdated && !p.pinned && !p.possible_update && p.latest) {
            result.push({
                manager: "brew",
                key: key(p),
                name: p.name,
                current: p.current,
                latest: p.latest,
                source: p.tap,
                brew: p,
            });
        }
    }
    for (const m of ids) {
        if (m === "brew" || m === "skills" || m === "bunx") {
            continue;
        }
        const data = cachedInventory(m, m === "pip" ? python : undefined);
        if (!data || data.notice || (m === "pip" && !data.python?.writable)) {
            continue;
        }
        const context = data.python?.selected;
        for (const p of applyPins(m, data.items, saved("uvxPins"), saved("localHolds"))) {
            const k = globalKey(m, context, p.id);
            if (
                !reserved.has(k) &&
                !p.pinned &&
                p.latest &&
                (m === "mas" || (p.managed && p.upgradable))
            ) {
                result.push({
                    manager: m,
                    key: k,
                    name: p.name,
                    current: p.current,
                    latest: p.latest,
                    source: p.origin || p.id,
                    entry: p,
                    python: context,
                });
            }
        }
    }
    return result;
}

export type Plan = { lines: string[]; jobs: Job[] };
export async function prepareUpdates(rows: Candidate[], refresh: Refresh): Promise<Plan> {
    const lines: string[] = [];
    const tasks: Job[] = [];
    const byManager = new Map<Manager, Candidate[]>();
    for (const row of rows) {
        const list = byManager.get(row.manager) ?? [];
        list.push(row);
        byManager.set(row.manager, list);
    }
    for (const [manager, list] of byManager) {
        if (manager === "brew") {
            const packages = list.flatMap((p) => (p.brew ? [p.brew] : []));
            const reinstall = saved("caskReinstall") === 1;
            // eslint-disable-next-line no-await-in-loop
            const confirmed = await previewBrew(packages, reinstall);
            if (confirmed?.length !== packages.length) {
                throw Error("stale");
            }
            lines.push(...confirmed);
            tasks.push({
                manager,
                keys: packages.map(key),
                guard: "batch",
                title: confirmed.join("\n"),
                intents: packages.map((p) => ({
                    op: "upgrade",
                    id: p.id,
                    cask: p.cask,
                    current: p.current,
                    latest: p.latest,
                    source: p.tap,
                })),
                run: async (record) => {
                    try {
                        const outcomes = await invoke<Outcome[]>("upgrade_selected", {
                            ids: brewTargets(packages),
                            reinstall,
                            confirmed,
                        });
                        record?.(outcomes);
                        const errors = outcomes.flatMap(([id, , error]) =>
                            error ? [id + " · " + error] : [],
                        );
                        if (errors.length) {
                            throw Error(errors.join("\n"));
                        }
                    } finally {
                        await refresh(manager);
                    }
                },
            });
        } else {
            const path = list[0].python;
            // eslint-disable-next-line no-await-in-loop
            const plans = await previewUpgrades(
                manager,
                path,
                list.flatMap((p) => (p.entry ? [p.entry] : [])),
            );
            lines.push(...plans.map((p) => p.command));
            tasks.push(...upgradeJobs(manager, path, plans, (m) => void refresh(m)));
        }
    }
    return { lines, jobs: tasks };
}

export async function reviewSaved(
    row: Checkpoint,
    installed: Package[],
    updates: Candidate[],
    refresh: Refresh,
): Promise<Plan> {
    if (row.state === "done" || row.op === "manual") {
        throw Error("stale");
    }
    const { manager, id, python } = row;
    const cask = !!row.cask;
    const k = manager === "brew" ? String(cask) + ":" + id : globalKey(manager, python, id);
    if (row.op === "upgrade") {
        const candidate = updates.find((p) => p.key === k);
        if (
            !candidate ||
            (candidate.entry?.digest || candidate.current) !== row.current ||
            (row.location &&
                (!candidate.entry ||
                    JSON.stringify(reviewedEntry(candidate.entry).location) !==
                        JSON.stringify(row.location))) ||
            candidate.latest !== row.latest ||
            (row.source && candidate.source !== row.source)
        ) {
            throw Error("stale");
        }
        return prepareUpdates([candidate], refresh);
    }
    if (row.op === "install") {
        const item = {
            manager,
            id,
            cask,
            source:
                row.source ??
                (manager === "brew"
                    ? cask
                        ? "homebrew/cask"
                        : "homebrew/core"
                    : registrySource(manager)),
            version: row.latest ?? "",
        };
        const targets = parseSet(makeSet("Recovery", "collection", [item])).items;
        const state = await capture([manager], installed, python);
        const result = await preview(targets, state);
        if (!result.length) {
            throw Error("stale");
        }
        return { lines: result.map((p) => p.command), jobs: jobs(result, refresh) };
    }
    const brew = manager === "brew";
    let command: string;
    let perform: () => Promise<unknown>;
    if (brew) {
        const found = installed.find((p) => key(p) === k);
        if (
            !found ||
            found.current !== row.current ||
            found.pinned ||
            (row.source && found.tap !== row.source)
        ) {
            throw Error("stale");
        }
        const args = { id, cask, action: "uninstall", expected: found.current };
        command = await invoke<string>("manage", { ...args, confirmed: null });
        perform = () => invoke("manage", { ...args, confirmed: command });
    } else {
        const data = await readInventory(manager, python, false);
        const found = data.items.find((p) => p.id === id);
        if (
            data.notice ||
            !found ||
            !found.managed ||
            (row.location &&
                JSON.stringify(reviewedEntry(found).location) !== JSON.stringify(row.location)) ||
            (found.digest || found.current) !== row.current
        ) {
            throw Error("stale");
        }
        const args = { manager, python, id, op: "remove" };
        command = await invoke<string>("global_action", { ...args, confirmed: null });
        perform = () =>
            invoke("global_action", { ...args, confirmed: command, ...reviewedEntry(found) });
    }
    if (!command) {
        throw Error("stale");
    }
    return {
        lines: [command],
        jobs: [
            {
                manager,
                snapshotPython: python,
                keys: [k],
                title: command,
                guard: "removal",
                intents: [
                    {
                        op: "remove",
                        id,
                        cask,
                        current: row.current,
                        python,
                        location: row.location,
                        source: row.source,
                    },
                ],
                run: async () => {
                    try {
                        await perform();
                    } finally {
                        if (!brew) {
                            forgetInventory(manager, python);
                        }
                        await refresh(manager);
                    }
                },
            },
        ],
    };
}
