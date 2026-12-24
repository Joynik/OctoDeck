import { expect, test } from "bun:test";

import type { Package } from "../src/brew-package";
import { installationMatches, problem, relations } from "../src/package-status";
const item = (id: string, ...deps: string[]) =>
    ({ id, cask: false, dependencies: deps.map((name) => [name, false]) }) as Package;
test("manual filter requires evidence and default hides only dependencies", () => {
    const unknown = item("app");
    const dep = { ...unknown, dependency: true };
    expect(installationMatches(unknown, 1)).toBe(true);
    expect(installationMatches(dep, 1)).toBe(false);
    expect(installationMatches(unknown, 2)).toBe(false);
    expect(installationMatches({ ...unknown, requested: true }, 2)).toBe(true);
    expect(installationMatches(dep, 3)).toBe(true);
    expect(installationMatches(dep, 0)).toBe(true);
});
test("dependency traversal preserves types, handles cycles and keeps the shortest path", () => {
    const a = item("a", "b", "c", "missing"),
        b = item("b", "a", "c"),
        c = item("c", "d"),
        d = item("d");
    const graph = relations(a, [a, b, c, d, { ...b, cask: true }]);
    expect(graph.direct.map((r) => [r.id, r.depth])).toEqual([
        ["b", 1],
        ["c", 1],
        ["missing", 1],
        ["d", 2],
    ]);
    expect(graph.reverse.map((r) => [r.id, r.cask])).toEqual([
        ["b", false],
        ["b", true],
    ]);
});
test("missing metadata does not imply removal", () => {
    expect(problem(item("app"))).toBeUndefined();
    expect(problem({ ...item("old"), lifecycle: "disabled" })).toBe("disabled");
});
test("history filters combine source, package, action, status and local date", async () => {
    const { matchHistory } = await import("../src/history");
    const time = new Date(2026, 0, 2, 23, 59).getTime();
    const row = { time, command: "brew install alpha", id: 1, state: "failed" as const };
    const rows = [row, { ...row, time: time + 60000 }, { ...row, command: "npm install alpha" }];
    expect(matchHistory(rows, "ALPHA install", 2, "2026-01-02", "brew")).toEqual([row]);
    expect(matchHistory(rows, "", 1, "", "")).toEqual([]);
});

test("skip only one release and resume after a deferral, without overriding pins", async () => {
    const { updateExclusions, canUpgrade } = await import("../src/update-policy");
    const old = { ...item("alpha"), current: "1", latest: "2", outdated: true };
    const next = { ...old, latest: "3" };
    const rules = [JSON.stringify(["false:alpha", "2", 0])];
    expect(canUpgrade(old, updateExclusions([old], [], rules, 20))).toBe(false);
    expect(canUpgrade(next, updateExclusions([next], [], rules, 20))).toBe(true);
    const wait = [JSON.stringify(["false:alpha", "", 25])];
    expect(canUpgrade(next, updateExclusions([next], [], wait, 24))).toBe(false);
    expect(canUpgrade(next, updateExclusions([next], [], wait, 25))).toBe(true);
    expect(canUpgrade({ ...next, pinned: true }, new Set())).toBe(false);
    expect(canUpgrade(next, updateExclusions([next], ["false:alpha"], ["bad"], 25))).toBe(false);
});
