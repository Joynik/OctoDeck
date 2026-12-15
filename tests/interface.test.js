import { expect, test } from "bun:test";

import { labels, languages } from "../src/i18n.ts";

test("every interface label is present in all three languages", () => {
    expect(languages).toEqual(["English", "Русский", "Українська"]);
    for (const translations of Object.values(labels)) {
        expect(translations).toHaveLength(languages.length);
        for (const value of translations) {
            expect(value.trim().length).toBeGreaterThan(0);
        }
    }
});

test("Homebrew type names are stable in every locale", () => {
    expect(labels.formula).toEqual(languages.map(() => "Formula"));
    expect(labels.cask).toEqual(languages.map(() => "Cask"));
});
