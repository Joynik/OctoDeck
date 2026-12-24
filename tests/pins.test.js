import { expect, test } from "bun:test";

import { applyPins } from "../src/global-inventory";
test("only an available uvx version suppresses an update, without mutating inventory", () => {
    const item = {
        id: "ruff",
        current: "1",
        latest: "3",
        cached: ["1", "2"],
        cached_paths: ["a", "b"],
    };
    expect(applyPins("uvx", [item], ["ruff=2"])[0]).toMatchObject({
        current: "2",
        pinned: true,
        path: "b",
        latest: "",
    });
    expect(applyPins("uvx", [item], ["ruff=4"])[0]).toBe(item);
    expect(applyPins("npm", [item], ["ruff=2"])[0].latest).toBe("3");
});
