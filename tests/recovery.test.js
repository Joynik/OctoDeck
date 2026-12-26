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

const accept = (data) => !data.notice;
test("a failed check returns its warning but preserves cached data", async () => {
    const { InventoryCache } = await import("../src/inventory-cache");
    const cache = new InventoryCache();

    await cache.read("go", async () => ({ latest: "2" }), accept);
    const failed = await cache.read("go", async () => ({ notice: "offline" }), accept);
    expect(failed.notice).toBe("offline");
    expect(cache.get("go")).toEqual({ latest: "2" });
});
