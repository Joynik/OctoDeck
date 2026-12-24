import { expect, test } from "bun:test";

import { annotate, editTag, emptyAnnotations, validAnnotations } from "../src/annotations";

test("renaming, merging and deleting shared tags preserves scoped notes", () => {
    const first = annotate(emptyAnnotations, "brew:false:foo", "terminal", [
        " CLI ",
        "cli",
        "Work",
    ]);
    const second = annotate(first, "npm:foo", "other", ["Work"]);
    expect(second.tags).toEqual(["CLI", "Work"]);
    expect(second.entries["npm:foo"].tags).toEqual(["Work"]);
    const renamed = editTag(second, "Work", "Project");
    expect(renamed.entries["brew:false:foo"].tags).toEqual(["CLI", "Project"]);
    const merged = editTag(renamed, "Project", "cli");
    expect(merged.tags).toEqual(["CLI"]);
    const deleted = editTag(merged, "CLI", "");
    expect(deleted.entries["npm:foo"]).toEqual({ note: "other", tags: [] });
    expect(annotate(deleted, "npm:foo", "", []).entries["npm:foo"]).toBeUndefined();
    expect(validAnnotations(deleted)).toBe(true);
    expect(validAnnotations({ tags: [], entries: { "npm:foo": { note: 1, tags: [] } } })).toBe(
        false,
    );
    expect(
        validAnnotations({ tags: [], entries: { "npm:foo": { note: "", tags: ["missing"] } } }),
    ).toBe(false);
});
