import { expect, test } from "bun:test";

import { compare, makeSet, parseSet } from "../src/package-set";
const item = { manager: "brew", id: "git", cask: false, version: "2", source: "homebrew/core" };
const source = makeSet("Work", "snapshot", [item]);
test("snapshots have a closed data format without executable directives", () => {
    expect(parseSet(source)).toEqual(source);
    for (const invalid of [
        { ...source, run: "doSomething" },
        { ...source, format: 2 },
        { ...source, items: [item, item] },
        ...["-v", "../a", "a.rb", "a;run", "a\nb", "x $(run)"].map((id) =>
            Object.assign({}, source, {
                items: [{ ...item, id }],
            }),
        ),
    ]) {
        expect(() => parseSet(invalid)).toThrow();
    }
});
test("compare by manager, cask kind, version and source; unavailable stays distinct", () => {
    const other = { ...item, manager: "npm", source: "npm" };
    const current = [
        { ...item, version: "3" },
        { ...item, cask: true },
    ];
    const available = new Set(["brew"]);
    expect(compare([item, other], current, available).map((v) => v.state)).toEqual([
        "differentVersion",
        "unsupported",
    ]);
    expect(compare([item], [], available)[0].state).toBe("absent");
    expect(compare([item], [{ ...item, source: "another/tap" }], available)[0].state).toBe(
        "differentSource",
    );
});

test("brew IDs and taps must describe one source", () => {
    expect(() =>
        parseSet(makeSet("Mixed", "snapshot", [{ ...item, id: "a/b/cli", source: "c/d" }])),
    ).toThrow();
    expect(
        parseSet(makeSet("OK", "snapshot", [{ ...item, id: "a/b/cli", source: "a/b" }])).items,
    ).toHaveLength(1);
});
