import { expect, mock, test } from "bun:test";

import { Window } from "happy-dom";

const win = new Window({ url: "https://toolatlas.local/" });
for (const prop of [
    "window",
    "document",
    "navigator",
    "HTMLElement",
    "Element",
    "Node",
    "MutationObserver",
    "CustomEvent",
    "Event",
    "NodeFilter",
    "DocumentFragment",
    "ResizeObserver",
    "HTMLInputElement",
    "HTMLFormElement",
    "HTMLSelectElement",
    "HTMLOptionElement",
    "HTMLTextAreaElement",
    "HTMLButtonElement",
    "localStorage",
    "getComputedStyle",
    "matchMedia",
    "requestAnimationFrame",
    "cancelAnimationFrame",
]) {
    Object.defineProperty(globalThis, prop, {
        value: win[prop],
        configurable: true,
        writable: true,
    });
}
document.body.innerHTML = '<div id="root"></div>';
const calls = [];
const pkg = {
    id: "alpha",
    repository: "example/alpha",
    location: "/opt/homebrew/Cellar/alpha/1",
    name: "Alpha",
    current: "1",
    latest: "2",
    tap: "homebrew/core",
    cask: false,
    outdated: true,
    description: "test package",
    dependencies: [],
    pinned: false,
};
const extra = {
    ...pkg,
    id: "beta",
    name: "Beta",
    tap: "homebrew/cask",
    path: "/Applications/Beta.app",
    current: "",
    cask: true,
    outdated: false,
};
mock.module("@tauri-apps/api/core", () => ({
    invoke: (cmd, args = {}) => {
        calls.push([cmd, args]);
        if (args.tool === "trust" && args.confirmed) {
            return Promise.resolve(
                JSON.stringify({
                    message: "Trusted",
                    added: [],
                    tap: {
                        name: "user/repo",
                        trusted: true,
                        official: false,
                        formulae: 1,
                        casks: 2,
                        formulaNames: ["user/repo/foo"],
                        caskNames: ["bar", "baz"],
                    },
                }),
            );
        }
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 2);
        const values = {
            receipt_changes: {
                incomplete: false,
                rows: [
                    { name: "one", modified: Date.now(), cask: false, version: "1" },
                    { name: "two", modified: yesterday.getTime(), cask: true, version: "2" },
                ],
            },
            catalog_metadata: { beta: { groups: ["productivity", "ai"], icon: null } },
            discovery: args.cask ? { beta: "150" } : { alpha: "95" },
            preferences: args.initial,
            load: [args.catalog ? [pkg, extra] : [pkg], ""],
            release_notes: [
                { date: "2026-01-03", tag: "v3", body: "newest changes" },
                { date: "2026-01-02", tag: "v2", body: "matching changes" },
            ],
            media: [null, []],
            applications: ["/Applications/Beta.app"],
            activity: [[], null, []],
            tool_output: args.offset ? [] : ["$ brew config", "test output"],
            upgrade_selected: [["alpha", false, "failed"]],
            tool:
                args.tool === "services"
                    ? '[{"name":"alpha","status":"started"}]'
                    : args.tool === "taps"
                      ? '[{"name":"user/repo","trusted":false,"official":false,"formulae":1,"casks":2,"formulaNames":["user/repo/foo"],"caskNames":["bar","baz"]}]'
                      : "preview-output",
        };
        return Promise.resolve(values[cmd] ?? null);
    },
}));
async function waitFor(condition, remaining = 150) {
    if (condition()) {
        return;
    }
    if (!remaining) {
        throw new Error(document.body.textContent.slice(0, 1000));
    }
    await Bun.sleep(10);
    return waitFor(condition, remaining - 1);
}
const button = (name) =>
    [...document.querySelectorAll("button")].find(
        (b) => b.textContent.trim().startsWith(name) || b.getAttribute("aria-label") === name,
    );
async function click(name) {
    await waitFor(() => button(name) && !button(name).disabled);
    button(name).click();
    await Bun.sleep(35);
}
test("settings, exclusions, batch failure, tools and explicit cleanup confirmation", async () => {
    await import("../src/main.tsx");
    await waitFor(() => document.querySelector("tbody")?.textContent.includes("Alpha"));
    await click("Cask");
    expect(document.querySelector("tbody")?.textContent ?? "").not.toContain("Alpha");
    await click("Formula");
    expect(document.querySelector("tbody").textContent).toContain("Alpha");
    await click("All");
    expect(document.querySelector(".package-kinds button").getAttribute("aria-pressed")).toBe(
        "true",
    );
    await click("Settings");
    expect(document.querySelector(".settings").textContent).toContain("Appearance");
    expect(document.querySelector(".settings").textContent).toContain("About ToolAtlas");
    await click("Report an issue");
    expect(calls.findLast(([cmd]) => cmd === "open_website")[1].address).toBe(
        "https://github.com/Joynik/ToolAtlas/issues/new",
    );
    await click("Back");
    await click("Show cards");
    expect(document.querySelector(".cards")).toBeTruthy();
    await click("Show list");
    await click("Exclude from updates");
    await click("Updates");
    expect(document.querySelector("section").textContent).toContain("No updates");
    await click("Installed");
    await click("Include in updates");
    await click("Updates");
    await click("Select filtered");
    await click("Update selected");
    await click("Select failed updates");
    expect(document.querySelector("section [role=alert]")).toBeNull();
    await waitFor(() => document.querySelector('header [aria-label="Notifications"] .danger'));
    expect(button("Update selected")).toBeTruthy();
    await click("Taps");
    await waitFor(() => document.querySelector(".operations").textContent.includes("user/repo"));
    await click("Trust tap");
    expect(document.querySelector(".plan").textContent).toContain("load code");
    await click("Cancel");
    const inventories = calls.filter(([cmd]) => cmd === "load").length;
    const reads = calls.filter(([, a]) => a.tool === "taps").length;
    await click("Trust tap");
    await click("Confirm");
    await waitFor(() => button("Revoke trust"));
    expect(calls.filter(([cmd]) => cmd === "load")).toHaveLength(inventories);
    expect(calls.filter(([, a]) => a.tool === "taps")).toHaveLength(reads);
    await click("Services");
    await waitFor(() => button("Restart"));
    await click("Adopt apps");
    await waitFor(() => document.querySelector(".operations").textContent.includes("Beta.app"));
    await click("Beta");
    await waitFor(() => document.querySelector(".plan"));
    expect(document.querySelector(".operations .data-row").disabled).toBe(false);
    await click("Beta");
    expect(calls.filter(([, a]) => a.tool === "adopt" && a.confirmed === null)).toHaveLength(2);
    await click("Brewfile");
    expect(button("Export")).toBeTruthy();
    await click("Cleanup");
    await click("Preview");
    expect(calls.findLast(([, a]) => a.tool === "cleanup")[1].confirmed).toBeNull();
    await click("Cancel");
    expect(calls.filter(([, a]) => a.tool === "cleanup")).toHaveLength(1);
    await click("Preview");
    await click("Confirm");
    expect(calls.findLast(([, a]) => a.tool === "cleanup")[1].confirmed).toBe("preview-output");
    await click("Diagnostics");
    await click("Run");
    await waitFor(() =>
        document.querySelector("aside .tool-console")?.textContent.includes("test output"),
    );
    await click("History");
    expect(document.querySelector("h1").textContent).toBe("History");
}, 15000);

test("favorites preserve the package and Formula has no Finder shortcut", async () => {
    await import("../src/main.tsx");
    await click("Installed");
    const favorite = document.querySelector("tbody .star");
    favorite.click();
    await waitFor(() => favorite.getAttribute("aria-pressed") === "true");
    await click("Favorites");
    await waitFor(() => document.querySelector("tbody")?.textContent.includes("Alpha"));
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(
        document
            .querySelector("tbody .row-actions [aria-haspopup=menu]")
            .getAttribute("aria-label"),
    ).toBe("Actions · Alpha");
    expect(document.querySelector("aside [aria-haspopup=menu]").getAttribute("aria-label")).toBe(
        "Actions · Alpha",
    );
    expect(document.querySelector("aside .primary-actions [value=finder]")).toBeNull();
    await click("By category");
    expect(document.querySelectorAll(".categories button")).toHaveLength(1);
    document.querySelector(".categories button").click();
    await waitFor(() => document.querySelector("tbody")?.textContent.includes("Alpha"));
    await click("By category");
    expect(document.querySelector(".categories")).toBeTruthy();
    await click("All favorites");
    expect(document.querySelector("tbody").textContent).toContain("Alpha");
});

test("sidebar icons match their sections", async () => {
    await import("../src/main.tsx");
    await waitFor(() => document.querySelector("nav [title=Favorites]"));
    for (const [section, icon] of Object.entries({
        Favorites: "star",
        Diagnostics: "stethoscope",
        History: "history",
        Cleanup: "brush-cleaning",
        Services: "server",
        Taps: "git-branch",
    })) {
        expect(
            document.querySelector('nav [title="' + section + '"] .lucide-' + icon),
        ).toBeTruthy();
    }
});

test("tap contents, version-specific notes and local subscriptions", async () => {
    await import("../src/main.tsx");
    await click("Taps");
    await click("user/repo");
    expect(document.querySelector(".tap-details").textContent).toContain("foo");
    expect(document.querySelector(".tap-details").textContent).toContain("baz");
    await click("Installed");
    expect(document.querySelector(".location").textContent).toContain(
        "/opt/homebrew/Cellar/alpha/1",
    );
    expect(document.querySelector(".primary-actions button").textContent).not.toContain("2");
    await click("Release");
    await waitFor(() => document.querySelector("aside .notes")?.textContent === "matching changes");
    await click("Follow releases");
    expect(calls.findLast(([cmd]) => cmd === "persist")[1].settings.following).toEqual([
        "example/alpha",
    ]);
    await click("News");
    await waitFor(() => document.querySelectorAll(".news-reader details").length === 2);
    expect(document.querySelector(".news-reader details").textContent).toContain("newest changes");
    await click("Unfollow");
    expect(document.querySelectorAll(".news-reader details")).toHaveLength(0);
});

test("portable preferences preserve subscriptions and exclude the inventory", async () => {
    const { decodeSettings } = await import("../src/preferences.ts");
    const backup = {
        theme: 2,
        language: 1,
        uvxPins: ["ruff=0.9.0"],
        globalFavorites: ["npm:serve"],
        customFutureOption: true,
        widths: [220, 345],
        favorites: ["true:example"],
        following: ["org/project"],
        preferredSources: ["false:alpha=org/project/alpha"],
        excluded: ["false:alpha"],
    };
    expect(decodeSettings(backup)).toMatchObject(backup);
    expect(decodeSettings(backup)).not.toHaveProperty("inventory");
    expect(() => decodeSettings({ favorites: "invalid" })).toThrow();
    expect(() => decodeSettings({ widths: [220] })).toThrow();
});

test("migration sends only preferences and clears owned WebView keys after success", async () => {
    const { initialize, saved } = await import("../src/preferences.ts");
    localStorage.setItem("language", "2");
    localStorage.setItem("following", JSON.stringify(["org/project"]));
    localStorage.setItem("favorites", JSON.stringify(["true:alpha"]));
    localStorage.setItem("inventory", "{}");
    localStorage.setItem("unrelated", "keep");
    await initialize(() => {});
    const data = calls.findLast(([cmd]) => cmd === "preferences")[1].initial;
    expect(data.language).toBe(2);
    expect(data.favorites).toEqual(["true:alpha"]);
    expect(saved("following")).toEqual(["org/project"]);
    expect(data).not.toHaveProperty("inventory");
    expect(localStorage.getItem("language")).toBeNull();
    expect(localStorage.getItem("unrelated")).toBe("keep");
});

const rows = () => document.querySelector("tbody").textContent;
const count = () => calls.filter(([cmd]) => cmd === "discovery").length;
test("chart tabs filter both feeds without reloading", async () => {
    await click("Top charts");
    await waitFor(() => document.querySelector("tbody")?.textContent.includes("Beta"));
    expect(rows().indexOf("Alpha")).toBeGreaterThan(rows().indexOf("Beta"));
    const before = count();
    await click("Formula");
    expect(rows()).not.toContain("Beta");
    await click("Cask");
    expect(rows()).not.toContain("Alpha");
    expect(count()).toBe(before);
});

test("one Cask can appear in a primary category and AI", async () => {
    await click("Categories");
    await waitFor(() => document.querySelectorAll(".categories button").length === 18);
    expect(button("Artificial intelligence").textContent).toContain("1");
    expect(button("Productivity").textContent).toContain("1");
    await click("Artificial intelligence");
    expect(rows()).toContain("Beta");
    expect(rows()).not.toContain("Alpha");
});

test("recent Casks request a 30-day window and matching installs", async () => {
    await click("Recently added");
    await waitFor(() => calls.some(([cmd, a]) => cmd === "discovery" && a.since));
    const start = calls.findLast(([cmd, a]) => cmd === "discovery" && a.since)[1].since;
    expect(Math.round((Date.now() - Date.parse(start)) / 86400000)).toBe(30);
    expect(calls.findLast(([cmd, a]) => cmd === "discovery" && a.days)[1].days).toBe(30);
});

test("receipt dates include terminal changes and respect package filters", async () => {
    await import("../src/main.tsx");
    await click("Brew changes");
    await waitFor(() => document.querySelector(".changes tbody")?.textContent.includes("one"));
    expect(document.querySelector(".changes tbody").textContent).not.toContain("two");
    await click("3 days");
    expect(document.querySelector(".changes tbody").textContent).toContain("two");
    await click("Cask");
    expect(document.querySelector(".changes tbody").textContent).not.toContain("one");
    await click("Date range");
    expect(document.querySelectorAll(".changes input[type=date]").length).toBe(2);
    await click("Installed");
});
