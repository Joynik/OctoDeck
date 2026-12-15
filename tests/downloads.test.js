import { expect, test } from "bun:test";

import { downloads } from "../src/downloads.ts";
test("download windows end on last reported date; weekly bars run oldest first", () => {
    const days = Object.fromEntries(
        Array.from({ length: 90 }, (_, i) => [
            new Date(Date.UTC(2026, 1, 1 - i)).toISOString().slice(0, 10),
            1,
        ]),
    );
    days["2026-02-01"] = 2;
    const report = downloads(days);
    expect(report.week).toBe(8);
    expect(report.month).toBe(31);
    expect(report.weeks).toHaveLength(12);
    expect(report.weeks.at(-1)).toBe(8);
    delete days["2026-01-19"];
    expect(downloads(days).month).toBeUndefined();
    expect(downloads(days).weeks).toEqual([8]);
    expect(downloads({})).toBeUndefined();
});
