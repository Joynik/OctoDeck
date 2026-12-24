import { expect, test } from "bun:test";

import { categories, membership } from "../src/catalog";
const groups = (id, description, data = {}) =>
    membership(data, {
        id,
        name: id,
        description,
        cask: id.startsWith("font-"),
        tap: "homebrew/cask",
    }).map((i) => categories[i]);
test("classifies fonts and formulae while respecting category metadata", () => {
    expect(
        groups("font-test", "Developer font", {
            "font-test": { groups: ["utilities", "utilities"] },
        }),
    ).toEqual(["utilities", "fonts"]);
    expect(groups("foo", "SQL database server")).toEqual(["databases"]);
    expect(groups("bar", "Machine learning library")).toEqual(["ai"]);
});
