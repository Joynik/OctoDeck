import { expect, test } from "bun:test";

import { candidates, reviewSaved } from "../src/maintenance";
import { checkpoint, loadQueue, saveQueue } from "../src/resume";
import { upgradeJobs } from "../src/update-plans";
import { releaseKind } from "../src/update-policy";

const pkg = {
    id: "tool",
    name: "Tool",
    current: "1.0",
    latest: "2.0",
    tap: "homebrew/core",
    cask: false,
    outdated: true,
};
test("update center excludes uncertain, held and reserved upgrades", () => {
    const rows = candidates(
        [],
        [
            pkg,
            { ...pkg, id: "pinned", pinned: true },
            { ...pkg, id: "maybe", possible_update: true },
            { ...pkg, id: "busy" },
            { ...pkg, id: "unknown", latest: "" },
        ],
        new Set(["false:busy"]),
    );
    expect(rows.map((r) => r.key)).toEqual(["false:tool"]);
    expect(releaseKind("v1.2.3", "2.0.1")).toBe("majorChange");
    expect(releaseKind("1.2.3", "1.3.0")).toBe("minorChange");
    expect(releaseKind("1.2.3", "1.2.4")).toBe("patchChange");
    expect(releaseKind("nightly", "2026-11")).toBe("other");
});
test("recovery rejects changed installs, sources, targets and completed jobs before preview", async () => {
    const row = {
        manager: "brew",
        id: pkg.id,
        op: "upgrade",
        state: "queued",
        current: pkg.current,
        latest: pkg.latest,
        source: pkg.tap,
    };
    const rows = candidates(["brew"], [pkg], new Set());
    await Promise.all(
        [
            { current: "0.9" },
            { latest: "3.0" },
            { source: "other/tap" },
            { state: "done" },
            { op: "manual" },
            { op: "remove", source: "other/tap" },
        ].map((change) =>
            expect(reviewSaved({ ...row, ...change }, [pkg], rows, () => {})).rejects.toThrow(
                "stale",
            ),
        ),
    );
    const [job] = upgradeJobs(
        "npm",
        undefined,
        [{ item: { ...pkg, path: "/old" }, command: "demo" }],
        () => {},
    );
    const [saved] = checkpoint(job, "interrupted");
    await expect(
        reviewSaved(
            saved,
            [],
            [{ ...rows[0], key: job.keys[0], manager: "npm", entry: { ...pkg, path: "/new" } }],
            () => {},
        ),
    ).rejects.toThrow("stale");
});
test("queue checkpoints preserve partial results and never replay command text", () => {
    const original = globalThis.localStorage;
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => store.get(k),
        setItem: (k, v) => store.set(k, v),
        removeItem: (k) => store.delete(k),
    };
    try {
        const job = {
            manager: "brew",
            title: "never save me",
            intents: [
                { op: "upgrade", id: "a", cask: false },
                { op: "upgrade", id: "b", cask: true },
            ],
        };
        const completed = checkpoint(job, "failed", [
            ["a", false, null],
            ["b", true, "error"],
        ]);
        const active = { manager: "npm", intents: [{ op: "remove", id: "demo", current: "1" }] };
        saveQueue([], [active, { manager: "pip", title: "never save me" }], active, completed);
        expect(loadQueue().map((r) => r.state)).toEqual([
            "done",
            "failed",
            "interrupted",
            "queued",
        ]);
        expect(loadQueue().at(-1).op).toBe("manual");
        expect([...store.values()][0]).not.toContain("never save me");
        const key = [...store.keys()][0];
        store.set(
            key,
            JSON.stringify([
                { ...completed[0], command: "injected" },
                { ...completed[0], manager: "unknown" },
                { ...completed[0], location: ["partial"] },
            ]),
        );
        expect(loadQueue()).toEqual([]);
        store.set(key, "bad json");
        expect(loadQueue()).toEqual([]);
        saveQueue([], [], undefined, completed);
        expect(store.size).toBe(0);
    } finally {
        globalThis.localStorage = original;
    }
});

test("progress patches restore results and the running job across chunk boundaries", async () => {
    const { QueueJournal } = await import("../src/resume");
    const original = globalThis.localStorage;
    const storage = new Map();
    let total = 0;
    globalThis.localStorage = {
        getItem: (key) => storage.get(key),
        setItem: (key, value) => {
            total += value.length;
            storage.set(key, value);
        },
        removeItem: (key) => storage.delete(key),
    };
    try {
        const writer = new QueueJournal(),
            completed = [],
            previous = [];
        const pending = Array.from({ length: 100 }, (_, i) => ({
            manager: "npm",
            intents: [{ op: "upgrade", id: "demo-" + i, current: "1", latest: "2" }],
        }));
        writer.sync(previous, pending, completed);
        for (let i = 0; i < 68; i++) {
            const job = pending.shift();
            writer.begin(job);
            const rows = checkpoint(job, i === 63 ? "failed" : "done");
            writer.complete(rows, pending[0]);
            completed.push(...rows);
            writer.sync(previous, pending, completed);
        }
        writer.begin(pending[0]);
        expect(total).toBeLessThan(40000);
        expect(
            loadQueue()
                .slice(63, 70)
                .map((r) => r.state),
        ).toEqual(["failed", "done", "done", "done", "done", "interrupted", "queued"]);
        pending.splice(2, 1);
        writer.sync(previous, pending, completed, pending[0]);
        expect(loadQueue()[68].state).toBe("interrupted");
        expect(loadQueue().some((r) => r.id === "demo-70")).toBe(false);
        writer.sync(previous, [], []);
        expect(storage.size).toBe(0);
    } finally {
        globalThis.localStorage = original;
    }
});

test("size labels share binary units and distinguish absent measurements from zero", async () => {
    const { formatSize } = await import("../src/format-size");
    for (const [locale, zero, small, medium] of [
        [0, "0 B", "4 KiB", "1 MiB"],
        [1, "0 Б", "4 КиБ", "1 МиБ"],
        [2, "0 Б", "4 КіБ", "1 МіБ"],
    ]) {
        expect([0, 4096, 1048576, null, undefined].map((n) => formatSize(n, locale))).toEqual([
            zero,
            small,
            medium,
            "—",
            "—",
        ]);
    }
    expect(formatSize(1572864, 1)).toBe("1,5 МиБ");
});
test("inventory watchers stop on unsubscribe and stale interpreter routes expire", async () => {
    const { InventoryCache } = await import("../src/inventory-cache");
    const { NavigationCache, missingPython } = await import("../src/navigation-cache");
    const inventory = new InventoryCache(2);
    const routes = new NavigationCache();
    const revisions = [];
    const unsubscribe = inventory.subscribe(() => revisions.push(inventory.version()));
    await Promise.all(
        ["first", "gone", "active"].map(async (path) => {
            const id = JSON.stringify(["pip", path, true]);
            await inventory.read(id, async () => path);
            routes.set(JSON.stringify(["pip", path, "installed"]), path);
        }),
    );
    unsubscribe();
    expect(inventory.get('["pip","first",true]')).toBeUndefined();
    const missing = missingPython(["first", "gone", "active"], ["active"]);
    expect(missing('["pip","custom",true]')).toBe(false);
    routes.set("brew:1", "other");
    inventory.prune(missing);
    routes.prune(missing);
    expect(inventory.get('["pip","gone",true]')).toBeUndefined();
    expect(inventory.get('["pip","active",true]')).toBe("active");
    expect([...routes.values()]).toEqual(["active", "other"]);
    expect(revisions).toEqual([1, 2, 3]);
    expect(inventory.version()).toBe(4);
});
