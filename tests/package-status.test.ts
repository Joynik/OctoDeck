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

test("a Cask comparison rule suppresses only the selected build difference", async () => {
    const { applyCaskRules, canUpgrade } = await import("../src/update-policy");
    const { decodeSettings, portable } = await import("../src/preferences");
    const app = {
        ...item("editor"),
        cask: true,
        tap: "homebrew/cask",
        current: "2.43.1,123",
        latest: "2.43.1,123",
        app_version: { version: "2.43.1", build: "2.43.1" },
        possible_update: true,
        outdated: false,
    };
    const rows = [app, { ...app, id: "vendor/tools/editor", tap: "vendor/tools" }];
    expect(decodeSettings({}).caskReleaseOnly).toEqual([]);
    const rules = decodeSettings(portable({ caskReleaseOnly: ["true:editor"] })).caskReleaseOnly;
    const [matched, other] = applyCaskRules(rows, new Set(rules));
    expect(matched.possible_update).toBe(false);
    expect(matched.latest).toBe("2.43.1,123");
    expect(other.possible_update).toBe(true);
    expect(applyCaskRules(rows, new Set())[0].possible_update).toBe(true);
    const confirmed = { ...app, outdated: true, possible_update: false };
    const [upgrade, ...unchanged] = applyCaskRules(
        [
            confirmed,
            { ...app, latest: "2.43.2,123" },
            { ...app, latest: "2.43.10,123" },
            { ...app, latest: "2.43.1" },
            { ...app, app_version: undefined },
            { ...app, cask: false },
        ],
        new Set(rules),
    );
    expect(canUpgrade(upgrade, new Set())).toBe(true);
    expect(unchanged.every((row) => row.possible_update)).toBe(true);
});
