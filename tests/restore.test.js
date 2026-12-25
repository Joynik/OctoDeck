import { expect, test } from "bun:test";

import { compare, makeSet, parseSet, registrySource } from "../src/package-set";
import { finish, schedule } from "../src/queue";
import { capture, isAutomatic, jobs, snapshotTarget } from "../src/restore";
const job = (id) => ({ keys: [id], manager: "brew", title: id, attempts: 1 });
test("queue retries transient restores at the tail only, at most three times", () => {
    const [a, b, c] = ["a", "b", "c"].map(job);
    let rows = schedule([], [a, b, c, b]);
    expect(rows).toEqual([a, b, c]);
    rows = finish(rows, "network timeout");
    expect(rows.map((x) => x.title)).toEqual(["b", "c", "a"]);
    rows = finish(rows, "permission denied");
    rows = finish(rows, "");
    expect(rows[0].attempts).toBe(2);
    rows = finish(rows, "offline");
    expect(rows[0].attempts).toBe(3);
    expect(finish(rows, "offline")).toEqual([]);
    expect(finish([{ ...a, attempts: undefined }], "timeout")).toEqual([]);
    expect(finish([a], "cancelled")).toEqual([]);
});

test("automatic retention never treats named collections or user prefixes as generated snapshots", () => {
    const sample = { kind: "snapshot", created: 0, name: "ToolAtlas · 1970-01-01T00:00:00.000Z" };
    expect(isAutomatic(sample)).toBe(true);
    expect(isAutomatic({ ...sample, kind: "collection" })).toBe(false);
    expect(isAutomatic({ ...sample, name: "ToolAtlas · mine" })).toBe(false);
});

test("stale inventory differs from a fresh empty Homebrew list", async () => {
    expect((await capture(["brew"], null)).available.has("brew")).toBe(false);
    expect((await capture(["brew"], [])).available.has("brew")).toBe(true);
});

test("restore requires a registry source for packages that can be local or linked", () => {
    for (const manager of ["pip", "pipx", "dart", "cargo", "npm", "uv", "pnpm"]) {
        const entry = { id: "ruff", name: "ruff", current: "1", managed: true, upgradable: true };
        const available = new Set([manager]);
        const state = (item) =>
            compare(parseSet(makeSet("test", "snapshot", [item])).items, [], available)[0].state;
        const target = snapshotTarget(manager, entry);
        expect(state(target)).toBe("absent");
        expect(state({ ...target, version: "", source: registrySource(manager) })).toBe("absent");
        expect(state({ ...target, source: manager })).toBe("unsupported");
        expect(state(snapshotTarget(manager, { ...entry, upgradable: false }))).toBe("unsupported");
        if (manager === "pipx") {
            expect(state(snapshotTarget(manager, { ...entry, id: "ruff-test" }))).toBe(
                "unsupported",
            );
        }
    }
});

test("failed inspection cannot satisfy the automatic snapshot guard", async () => {
    const data = await capture(["pip"], null, undefined, undefined, async () => ({
        items: [],
        notice: "inspect failed",
    }));
    expect(data.available.has("pip")).toBe(false);
});

test("a mixed restore guards the planned Python even when a brew job runs first", async () => {
    const plans = [
        { item: { manager: "brew", id: "one" }, command: "one" },
        { item: { manager: "pip", id: "two" }, command: "two", python: "/python-a" },
    ];
    const batch = jobs(plans, async () => {});
    expect(batch.map((j) => j.snapshotPython)).toEqual(["/python-a", "/python-a"]);
    const data = await capture(["pip"], null, batch[0].snapshotPython, undefined, async () => ({
        items: [],
        notice: "",
        python: { selected: "/python-b" },
    }));
    expect(data.available.has("pip")).toBe(false);
});
