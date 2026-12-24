import { expect, test } from "bun:test";

import { velocity } from "../src/velocity";
test("velocity compares disjoint daily rates and rejects unreliable samples", () => {
    expect(
        velocity(
            { a: "60", b: "30", c: "10", d: "0", e: "3", f: "2" },
            { a: "120", b: "90", c: "15", d: "60", f: "1" },
            30,
            90,
        ),
    ).toEqual({ a: "100", b: "0", d: "-100" });
    expect(velocity({ a: "90" }, { a: "365" }, 90, 365)).toEqual({ a: "0" });
});
