import { expect, test } from "bun:test";

import { decodeSettings } from "../src/preferences";

test("settings keep future fields and reject corrupt annotations", () => {
    const settings = {
        future: { display: true },
        annotations: { tags: ["AI"], entries: { "npm:demo": { tags: ["AI"], note: "local" } } },
    };
    expect(decodeSettings(settings)).toMatchObject(settings);
    expect(() =>
        decodeSettings({
            ...settings,
            annotations: { tags: [], entries: settings.annotations.entries },
        }),
    ).toThrow();
});
