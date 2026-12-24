import { expect, test } from "bun:test";

import { finish, schedule } from "../src/queue";
const job = (id) => ({ keys: [id], manager: "brew", title: id, attempts: 1 });
test("queue retries transient restores at the tail only, at most three times", () => {
    const [a, b, c] = ["a", "b", "c"].map(job);
    let rows = schedule([], [a, b, c, b]);
    expect(rows).toEqual([a, b, c]);
    rows = finish(rows, "network timeout");
    expect(rows.map((x) => x.title)).toEqual(["b", "c", "a"]);
    rows = finish(rows, "permission denied");
    rows = finish(rows, "");
    expect(rows[0].attempts).toBe(2);
    rows = finish(rows, "offline");
    expect(rows[0].attempts).toBe(3);
    expect(finish(rows, "offline")).toEqual([]);
    expect(finish([{ ...a, attempts: undefined }], "timeout")).toEqual([]);
    expect(finish([a], "cancelled")).toEqual([]);
});
