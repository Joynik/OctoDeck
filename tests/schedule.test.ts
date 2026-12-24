import { expect, test } from "bun:test";

import { due, newer } from "../src/schedule";
test("disabled checks stay off, focus and timed checks throttle", () => {
    expect(due(0, 0, 1e10, true)).toBe(false);
    expect(due(1, 0, 1e10, false)).toBe(false);
    expect(due(1, 0, 2000, true)).toBe(false);
    expect(due(1, 0, 301000, true)).toBe(true);
    expect(due(2, 0, 3600000, false)).toBe(true);
    expect(due(3, 0, 3600000, false)).toBe(false);
    expect(newer("v0.10.0", "0.9.0")).toBe(true);
    expect(newer("0.10.0-beta", "0.9.0")).toBe(false);
    expect(newer("0.9.2", "0.10.0")).toBe(false);
});
