import { expect, test } from "bun:test";

import * as settings from "../src/preferences";

test("a failed restore never leaks into later writes", async () => {
    const original = globalThis.window;
    const saved = [];
    let fail = true;
    globalThis.window = {
        __TAURI_INTERNALS__: {
            invoke: async (name, args) => {
                if (name === "preferences") {
                    return { favorites: ["original"] };
                }
                if (name === "persist") {
                    if (fail) {
                        throw Error("disk");
                    }
                    saved.push(args.settings);
                }
            },
        },
    };
    try {
        await settings.initialize(() => {});
        const restore = settings.restoreSettings;
        await expect(restore({ favorites: ["imported"] })).rejects.toThrow("disk");
        expect(settings.saved("favorites")).toEqual(["original"]);
        fail = false;
        settings.save("language", 1);
        await settings.persisted();
        expect(saved.at(-1).favorites).toEqual(["original"]);
        await restore({ favorites: ["imported"] });
        expect(settings.saved("favorites")).toEqual(["imported"]);
    } finally {
        globalThis.window = original;
    }
});

test("portable settings omit local uvx references on external disks without changing local records", () => {
    const id = "uvx:private-tool:/Volumes/External/env";
    const local = {
        globalFavorites: [id, "npm:serve"],
        uvxPins: ["private-tool:/Volumes/External/env=1", "ruff=2"],
        annotations: { tags: [], entries: { [id]: { note: "private", tags: [] } } },
    };
    const copy = settings.portable(local);
    expect(copy.globalFavorites).toEqual(["npm:serve"]);
    expect(copy.uvxPins).toEqual(["ruff=2"]);
    expect(copy.annotations.entries).toEqual({});
    expect(local.annotations.entries[id].note).toBe("private");
});
