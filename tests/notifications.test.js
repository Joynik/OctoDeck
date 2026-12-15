import { expect, test } from "bun:test";

import { notifications, trustTarget } from "../src/notifications";

test("split Homebrew output into typed rows with indented details", () => {
    expect(
        notifications("Warning: a\n  details\r\n==> Info: b\n[WARN] c\nError: d", "failed"),
    ).toEqual([
        { severity: "failure", text: "failed" },
        { severity: "warning", text: "a\ndetails" },
        { severity: "info", text: "b" },
        { severity: "warning", text: "c" },
        { severity: "failure", text: "d" },
    ]);
});
test("plain messages have their own rows, blank lines are skipped", () => {
    expect(notifications("one\n\ntwo", "")).toHaveLength(2);
    expect(notifications("", "")).toEqual([]);
    expect(notifications("==> Checking updates\nWarning:\nread this", "")).toEqual([
        { severity: "info", text: "Checking updates" },
        { severity: "warning", text: "read this" },
    ]);
});

test("only offer trust for explicit, consistent Homebrew notices", () => {
    const warning = "Skipping a/b because it is not trusted. Run 'brew trust a/b' to trust it.";
    expect(trustTarget(warning)).toBe("a/b");
    expect(notifications(warning + "\n" + warning, "")).toHaveLength(1);
    expect(trustTarget("Skipping a/b.")).toBeUndefined();
    expect(trustTarget(warning.replace("trust a/b", "trust c/d"))).toBeUndefined();
    const refused = notifications(
        "",
        "Error: Refusing to load formula foo from untrusted tap a/b.\nRun 'brew trust a/b'",
    );
    expect(refused).toHaveLength(1);
    expect(trustTarget(refused[0].text)).toBe("a/b");
});
