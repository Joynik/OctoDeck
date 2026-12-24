import { expect, test } from "bun:test";

import { finish, schedule } from "../src/queue";
import { capture, isAutomatic } from "../src/restore";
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
