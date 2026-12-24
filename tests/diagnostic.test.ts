import { expect, test } from "bun:test";

import { diagnostic } from "../src/history";
test("support report omits package names, paths, tokens, and untrusted verbs", () => {
    const record = {
        time: 0,
        id: 1,
        command: "brew install /Users/person/secret --token password",
        state: "failed" as const,
        exit_code: 9,
        duration_ms: 450,
    };
    expect(diagnostic([record])).toBe("brew install | failed | 9 | 450 ms");
    expect(
        diagnostic(
            Array.from({ length: 200 }, () => ({
                ...record,
                command: "/private/bin/tool password",
            })),
        ).split("\n"),
    ).toHaveLength(50);
    expect(diagnostic([{ ...record, command: "brew password" }])).not.toContain("password");
});
