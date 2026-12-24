import { expect, test } from "bun:test";

import { portable } from "../src/preferences";
test("portable backups never copy unknown settings, CLI trust or token-shaped notes", () => {
    const data = portable({
        theme: 2,
        githubCli: 1,
        remoteHosts: ["kiri.local"],
        token: "private",
        enabledManagers: ["brew"],
        favorites: ["true:demo"],
    });
    expect(data).toEqual({ theme: 2, enabledManagers: ["brew"], favorites: ["true:demo"] });
    expect(() =>
        portable({
            annotations: { tags: [], entries: { "npm:demo": { tags: [], note: "password=abc" } } },
        }),
    ).toThrow();
    expect(() => portable({ widths: [1] })).toThrow();
});
