import { expect, test } from "bun:test";

import { otherName, sourceOptions } from "../src/source-options";

const id = "joynik/tap/pi";
const agent = "homebrew/core/pi-coding-agent";
const same = "demo/tap/pi";
const candidates = [same, agent, "homebrew/core/pipx"];
test("Pi suggests the coding agent separately from same-name sources", () => {
    expect(sourceOptions(id, candidates, "", "")).toEqual({ exact: [same], matches: [agent] });
    expect(otherName(id, agent)).toBe(true);
    expect(otherName(id, same)).toBe(false);
});
test("manual search keeps the selected pair and never adds an unknown target", () => {
    expect(sourceOptions(id, candidates, "PIPX", agent)).toEqual({
        exact: [same, agent],
        matches: ["homebrew/core/pipx"],
    });
    expect(sourceOptions(id, candidates, "unknown", "").matches).toEqual([]);
});
