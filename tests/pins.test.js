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
test("local holds are scoped and never remove native protection", async () => {
    const { holdKey } = await import("../src/global-inventory");
    const item = { id: "demo", current: "1", latest: "2", managed: true, upgradable: true };
    const holds = [holdKey("cargo", item)];
    expect(applyPins("cargo", [item], [], holds)[0]).toMatchObject({
        held: true,
        latest: "",
        upgradable: false,
    });
    expect(applyPins("uv", [item], [], holds)[0]).toBe(item);
    expect(applyPins("rustup", [{ ...item, pinned: true }], [], [])[0]).toMatchObject({
        protected: true,
        pinned: false,
    });
    expect(item.latest).toBe("2");
});
test("pip holds survive upgrades without storing private paths", async () => {
    const { holdKey } = await import("../src/global-inventory");
    const key = (py, v) =>
        holdKey("pip", {
            id: "ruff",
            path: `/Users/test/python${py}/site-packages/ruff-${v}.dist-info`,
        });
    expect(key("3.14", 1)).toBe(key("3.14", 2));
    expect(key("3.14", 1)).not.toBe(key("3.13", 1));
    expect(key("3.14", 1)).not.toContain("/Users/");
});
