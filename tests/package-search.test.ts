import { expect, test } from "bun:test";

import { preferInstalled, rankedPackages } from "../src/package-search";
test("search respects manager order within a rank and keeps provider-only matches", () => {
    const items = [
        { name: "flask", detail: "app for Python" },
        { name: "alpha" },
        { name: "pyright" },
        { name: "pyenv" },
        { name: "PY" },
        { name: "mypy" },
    ];
    expect(rankedPackages(items, "py").map((row) => row.name)).toEqual([
        "PY",
        "pyright",
        "pyenv",
        "mypy",
        "flask",
    ]);
    expect(rankedPackages(items, "py", true).at(-1)?.name).toBe("alpha");
    expect(rankedPackages(items, "")).toBe(items);
});
test("installed packages only replace their own catalog entries", () => {
    const base = { name: "demo", id: "demo", tap: "homebrew/cask", current: "", cask: true };
    const installed = { ...base, id: "homebrew/cask/demo", current: "1" };
    const thirdParty = { ...base, tap: "other/tap", id: "other/tap/demo" };
    const formula = { ...base, cask: false, tap: "homebrew/core" };
    const variant = { ...base, id: "demo@beta" };
    const rows = [base, installed, thirdParty, formula, variant];
    expect(preferInstalled(rows)).toEqual([installed, thirdParty, formula, variant]);
});
