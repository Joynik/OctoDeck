import { expect, mock, test } from "bun:test";

import { Window } from "happy-dom";

const win = new Window({ url: "https://octodeck.local/" });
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
    "EventTarget",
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
const allManagers = [
    "brew",
    "mas",
    "cargo",
    "go",
    "dart",
    "npm",
    "npx",
    "pnpm",
    "pip",
    "pipx",
    "uv",
    "uvx",
    "bun",
    "bunx",
    "mise",
    "android",
    "ollama",
    "skills",
];
let installedManagers = [...allManagers];
let invalidPaths = [];
let defaultPython;
let possible = false;
let tagged = false;
let corruptSettings = false;
let ollamaRunning = false;
const startup = Promise.withResolvers();
let rejectUnlock = false;
let deferredStatus;
let firstLoad = true;
let delayedMas;
let slowInstall;
let delayedModel;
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
const candidate = {
    ...extra,
    current: "1",
    latest: "3",
    auto_updates: true,
    possible_update: true,
    app_version: { version: "2.4", build: "2401" },
};
mock.module("@tauri-apps/api/core", () => ({
    invoke: (cmd, args = {}) => {
        calls.push([cmd, args]);
        if (cmd === "manager_status" && deferredStatus) {
            return args.startup
                ? Promise.resolve({ partial: true, installed: [], running: false })
                : deferredStatus.promise;
        }
        if (cmd === "local_paths" && args.key === "python3") {
            defaultPython = args.reset ? undefined : args.interpreter;
        }
        if (cmd === "global_action" && args.manager === "skills") {
            return Promise.resolve(
                args.confirmed ? "↑ test-package has an update" : "skills check",
            );
        }
        if (cmd === "global_action" && args.confirmed && delayedModel) {
            return delayedModel.promise;
        }
        if (cmd === "change" && args.id === "beta" && slowInstall) {
            return slowInstall.promise;
        }
        if (cmd === "reveal_window") {
            calls.at(-1)[1] = {
                hasScreen: !!document.querySelector(
                    ".dashboard h1,.settings [data-page],#root .h-screen button",
                ),
            };
        }
        if (cmd === "disk_access") {
            return Promise.resolve([
                {
                    name: "Cargo",
                    path: "/Volumes/Test/cache",
                    state: args.recheck ? "accessible" : "denied",
                },
            ]);
        }
        if (cmd === "security_rules") {
            if (rejectUnlock && args.unlock) {
                return Promise.reject(new Error("locked"));
            }
            return Promise.resolve(args.next ?? { launch: true, removal: false });
        }
        if (cmd === "details" && args.id === "beta") {
            return Promise.resolve(possible ? candidate : { ...extra, latest: "3" });
        }
        if (cmd === "inventory_global" && args.manager === "mas" && delayedMas) {
            return delayedMas.promise;
        }
        if (cmd === "snapshot") {
            return Promise.resolve({
                time: 1,
                rows: [{ ...pkg, name: "Cached Alpha", dependency: false }],
            });
        }
        if (cmd === "load" && firstLoad) {
            firstLoad = false;
            return startup.promise;
        }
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
        if (cmd === "install_manager") {
            installedManagers.push(args.manager);
        }
        if (cmd === "start_ollama") {
            ollamaRunning = true;
        }
        const values = {
            remote_inventory: [],
            remote_action: "brew install --formula demo",
            manager_offers: args.missing?.includes("pipx")
                ? [
                      {
                          manager: "pipx",
                          package: "pipx",
                          command: "brew install pipx",
                          version: "1.7",
                      },
                  ]
                : args.missing?.includes("pnpm")
                  ? [
                        {
                            manager: "pnpm",
                            package: "pnpm",
                            version: "11",
                            command: "brew install --formula homebrew/core/pnpm",
                        },
                    ]
                  : [],
            manager_versions: {
                brew: "7.0.22",
                npm: "12.2.3",
                npx: "12.2.4",
                ollama: "0.40.25",
                python: "3.15.0",
                pip: "26.1",
                pnpm: "11.0.0",
            },
            manager_status: {
                installed: [...installedManagers],
                running: ollamaRunning,
                invalidPaths,
            },
            receipt_changes: {
                incomplete: false,
                rows: [
                    { name: "one", modified: Date.now(), cask: false, version: "1" },
                    { name: "two", modified: yesterday.getTime(), cask: true, version: "2" },
                ],
            },
            disk_usage: {
                available: true,
                points: [
                    [172800, 1048576],
                    [259200, 2097152],
                ],
            },
            catalog_metadata: { beta: { groups: ["productivity", "ai"], icon: null } },
            discovery: args.cask ? { beta: "150" } : { alpha: "95" },
            mac_apps: ["intel", "universal"].map((architecture, i) => ({
                path: "/Applications/Editor" + i + ".app",
                name: "Editor" + i,
                bundle: "org.example.editor",
                version: "1",
                architecture,
                receipt: false,
            })),
            preferences: corruptSettings ? { githubCli: 1, annotations: null } : args.initial,
            local_paths: {
                home: "/Users/demo",
                interpreters: [
                    ...new Set(
                        [
                            defaultPython,
                            "/example/python3.15",
                            "/example/python3.14",
                            "/example/python3.13",
                        ].filter(Boolean),
                    ),
                ],
                manual:
                    args.key === "brew" && !args.reset
                        ? { brew: "/usr/local/bin/brew" }
                        : defaultPython
                          ? { python3: defaultPython }
                          : {},
                detected: {
                    brew: "/opt/homebrew/bin/brew",
                    appdir: "/Applications",
                    cargo: "/Users/demo/.cargo/bin/cargo",
                    go: "/Users/demo2/go",
                },
            },
            github_status: calls.some(([action]) => action === "github_login")
                ? { state: "connected", login: "octo-example" }
                : { state: "public" },
            github_login: null,
            previous_settings: { githubCli: 0, historyLimit: 250 },
            configure_preferences: null,
            global_action: args.confirmed ? "done" : "ollama pull " + args.id,
            inventory_global: {
                python:
                    args.manager === "pip"
                        ? {
                              paths: [
                                  "/example/python3.15",
                                  "/example/python3.14",
                                  "/example/python3.13",
                              ],
                              selected: args.python ?? defaultPython ?? "/example/python3.15",
                              writable: false,
                          }
                        : undefined,
                notice: "",
                items: [
                    {
                        id: "test-package",
                        name: "Test package",
                        current: "1",
                        latest: args.updates ? "2" : "",
                        path: "",
                        detail: "",
                        managed: true,
                        upgradable: true,
                    },
                ],
            },
            load: [
                possible
                    ? [pkg, candidate]
                    : tagged
                      ? [
                            { ...pkg, dependencies: [["libdemo", false]] },
                            {
                                ...pkg,
                                name: "LibDemo",
                                id: "libdemo",
                                dependency: true,
                                outdated: false,
                            },
                        ]
                      : args.catalog
                        ? [pkg, extra]
                        : [pkg],
                "",
            ],
            release_notes: [
                { date: "2026-01-03", tag: "v3", body: "newest changes" },
                { date: "2026-01-02", tag: "v2", body: "matching changes" },
            ],
            media: [null, []],
            applications: ["/Applications/Beta.app"],
            activity: delayedModel
                ? [
                      [],
                      "ollama pull qwen3:4b",
                      ['{"status":"downloading","completed":25,"total":100}'],
                      null,
                  ]
                : [[], null, []],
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
    if (name === "Settings") {
        await waitFor(() => document.querySelector(".settings-nav input"));
    }
    await Bun.sleep(35);
}

function appTest(name, scenario, options = {}) {
    test(
        name,
        async () => {
            const { mount } = await import("../src/main.tsx");
            const { readInventory, forgetInventory } = await import("../src/global-inventory");
            calls.length = 0;
            defaultPython = undefined;
            localStorage.clear();
            installedManagers = allManagers.filter((m) => !options.missing?.includes(m));
            invalidPaths = options.invalidPaths ?? [];
            possible = !!options.possible;
            tagged = !!options.tagged;
            if (tagged) {
                localStorage.setItem(
                    "annotations",
                    JSON.stringify({
                        tags: ["Work"],
                        entries: { "brew:false:alpha": { note: "", tags: ["Work"] } },
                    }),
                );
            }
            firstLoad = !!options.slow;
            ollamaRunning = !!options.running;
            delayedMas = undefined;
            slowInstall = undefined;
            delayedModel = undefined;
            if (options.enabled) {
                localStorage.setItem(
                    "enabledManagers",
                    JSON.stringify(["brew", "mas", ...options.enabled]),
                );
            }
            if (options.cachedMas) {
                forgetInventory("mas");
                await readInventory("mas", undefined, false);
            }
            const unmount = mount(document.getElementById("root"));
            try {
                if (!options.slow) {
                    await waitFor(() => document.querySelector(".dashboard h1"));
                    await click("Homebrew");
                    await waitFor(
                        () =>
                            document.querySelector("tbody")?.textContent.includes("Alpha") &&
                            !document.querySelector("tbody")?.textContent.includes("Cached Alpha"),
                    );
                    if (options.favorites) {
                        await click("Favorites");
                    }
                }
                await scenario();
            } finally {
                unmount();
                localStorage.clear();
            }
        },
        options.timeout,
    );
}
appTest(
    "possible cask updates require manual confirmation and stay out of batches",
    async () => {
        await click("Updates");
        const selector = 'tr[data-id="true:beta"]';
        await waitFor(() =>
            document.querySelector(selector)?.textContent.includes("Possible update"),
        );
        await click("Select filtered");
        expect(button("Update selected").textContent).toContain("1");
        document.querySelector(selector).click();
        await waitFor(() =>
            document.querySelector(".inspector .facts")?.textContent.includes("App version"),
        );
        const facts = document.querySelector(".inspector .facts").textContent;
        expect(facts).toContain("App version2.4");
        expect(facts).toContain("Homebrew1");
        expect(facts).toContain("2401");
        const action = document.querySelector("aside .primary-actions button");
        expect(action.textContent).toBe("Reinstall");
        expect(document.querySelector("aside .primary-actions [title=Open]").textContent).toBe("");
        action.click();
        await waitFor(() => document.querySelector('[role="dialog"]'));
        expect(calls.some(([cmd]) => cmd === "manage")).toBe(false);
        [...document.querySelectorAll('[role="dialog"] button')]
            .find((b) => b.textContent === "Reinstall")
            .click();
        await waitFor(() => calls.some(([cmd]) => cmd === "manage"));
        expect(calls.find(([cmd]) => cmd === "manage")[1]).toMatchObject({
            id: "beta",
            action: "reinstall",
            confirmed: "3",
            expected: "1",
        });
    },
    { possible: true },
);
test("a pip-only dashboard opens before interpreter discovery and remains visible", async () => {
    const { mount } = await import("../src/main.tsx");
    calls.length = 0;
    localStorage.clear();
    localStorage.setItem("enabledManagers", JSON.stringify(["pip"]));
    deferredStatus = Promise.withResolvers();
    const stop = mount(document.getElementById("root"));
    try {
        await waitFor(() => calls.some(([cmd, args]) => cmd === "manager_status" && !args.startup));
        expect(document.querySelector(".dashboard h1")).toBeTruthy();
        expect(document.querySelector(".settings")).toBeNull();
        expect(calls.filter(([cmd]) => cmd === "reveal_window")).toHaveLength(1);
        deferredStatus.resolve({ installed: ["pip"], running: false });
        await waitFor(() => document.querySelector('.manager-rail [aria-label="Python"]'));
        const { readInventory, publishBackgroundInventory } =
            await import("../src/global-inventory");
        await waitFor(() => document.querySelector(".ecosystem-stats .has-updates"));
        const result = await readInventory("pip", undefined, true);
        result.items = [];
        expect(publishBackgroundInventory("pip", undefined, result)).toBe(true);
        await waitFor(() => document.querySelector('.ecosystem-stats [aria-label="Updates 0"]'));
        expect(calls.filter(([cmd]) => cmd === "reveal_window")).toHaveLength(1);
    } finally {
        stop();
        deferredStatus = undefined;
        localStorage.clear();
    }
});
test("locked startup reveals only retry and never reads package data", async () => {
    const { mount } = await import("../src/main.tsx");
    calls.length = 0;
    rejectUnlock = true;
    const stop = mount(document.getElementById("root"));
    try {
        await waitFor(() => calls.some(([cmd]) => cmd === "reveal_window"));
        expect(calls.find(([cmd]) => cmd === "reveal_window")[1].hasScreen).toBe(true);
        expect(
            calls.some(([cmd]) =>
                ["preferences", "snapshot", "manager_status", "load"].includes(cmd),
            ),
        ).toBe(false);
        expect(document.querySelector(".dashboard")).toBeNull();
    } finally {
        stop();
        rejectUnlock = false;
    }
});
appTest(
    "a slow startup refresh allows navigation and does not enqueue abandoned catalog pages",
    async () => {
        await waitFor(() => document.querySelector(".dashboard h1")?.textContent === "Dashboard");
        await waitFor(() => calls.some(([cmd]) => cmd === "reveal_window"));
        expect(calls.filter(([cmd]) => cmd === "reveal_window")).toEqual([
            ["reveal_window", { hasScreen: true }],
        ]);
        expect(calls.find(([cmd]) => cmd === "manager_status")[1].startup).toEqual([]);
        expect(document.querySelector(".dashboard").textContent).toContain("Homebrew");
        expect(document.querySelector(".dashboard").textContent).toContain("Mac App Store");
        expect(document.querySelector(".dashboard").textContent).toContain("—");
        await waitFor(() => document.querySelector(".disk-summary")?.textContent.includes("2 MiB"));
        expect(calls.some(([cmd, args]) => cmd === "disk_usage" && args.refresh)).toBe(false);
        expect(document.querySelector(".disk-summary .usage-ring").textContent).toContain("8 MiB");
        expect(document.querySelectorAll(".dashboard .ecosystem-stats")).toHaveLength(2);
        expect(document.querySelector(".summary-totals button")).toBeNull();
        expect(document.querySelector(".dashboard .page-header button")).toBeNull();
        await click("Detailed");
        expect(document.querySelector(".ecosystem-stats")).toBeTruthy();
        await click("Compact");
        await click("Homebrew");
        await waitFor(() => document.querySelector("tbody")?.textContent.includes("Cached Alpha"));
        await click("Updates");
        await click("Select filtered");
        expect(button("Update selected").disabled).toBe(true);
        await click("All packages");
        await click("Mac App Store");
        await waitFor(() => document.querySelector(".global-packages"));
        expect(document.querySelector("main nav").textContent).not.toContain("Mac apps");
        await click("Settings");
        expect(document.querySelector(".settings")).toBeTruthy();
        await click("Back");
        await click("Homebrew");
        expect(calls.filter(([cmd]) => cmd === "load")).toHaveLength(1);
        expect(document.querySelector("tbody").textContent).toContain("Cached Alpha");
        startup.resolve([[pkg], ""]);
        await waitFor(
            () =>
                document.querySelector("tbody") &&
                !document.querySelector("tbody").textContent.includes("Cached Alpha"),
        );
        await click("Updates");
        if (button("Clear")) {
            await click("Clear");
        }
        await click("Installed");
    },
    { slow: true },
);
appTest(
    "settings, exclusions, batch failure, tools and explicit cleanup confirmation",
    async () => {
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
        expect(document.querySelector(".settings").textContent).toContain("About OctoDeck");
        await click("Local paths");
        const pathReads = calls.filter(([cmd]) => cmd === "load").length;
        await waitFor(() =>
            document.querySelector('.settings button[title="Local paths · brew"]:not([disabled])'),
        );
        expect(document.querySelector(".settings section").textContent).toContain(
            "/opt/homebrew/bin/brew",
        );
        expect(document.querySelector(".settings section").textContent).toContain("/Applications");
        document
            .querySelector('.settings button[title="Local paths · brew"]:not([disabled])')
            .click();
        await waitFor(() => calls.filter(([cmd]) => cmd === "load").length > pathReads);
        expect(calls.findLast(([cmd]) => cmd === "load")[1].reuse).toBe(false);
        await click("About OctoDeck");
        await click("Report an issue");
        expect(calls.findLast(([cmd]) => cmd === "open_website")[1].address).toBe(
            "https://github.com/Joynik/OctoDeck/issues/new",
        );
        await click("Back");
        await click("Show cards");
        expect(document.querySelector(".cards")).toBeTruthy();
        await click("Show list");
        await click("Exclude from updates");
        const updatesTab = document.querySelector('.group-nav [aria-label="Updates"]');
        updatesTab.click();
        await waitFor(
            () =>
                updatesTab.getAttribute("aria-current") === "page" &&
                document.querySelector("section")?.textContent.includes("No updates"),
        );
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
        await waitFor(() =>
            document.querySelector(".operations")?.textContent.includes("user/repo"),
        );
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
        await click("Mac apps");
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
    },
    { timeout: 15000 },
);

appTest("favorites preserve the package and Formula has no Finder shortcut", async () => {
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
    await click("Shared favorites");
    await waitFor(() => document.querySelector(".library-row")?.textContent.includes("Alpha"));
    expect(document.querySelector('.news [aria-label="Package manager"]')).toBeTruthy();
    expect(document.querySelector("main nav")).toBeNull();
    await click("Homebrew");
    await click("Favorites");
    await click("By category");
    await waitFor(() => document.querySelector(".categories button"));
    expect(document.querySelectorAll(".categories button")).toHaveLength(1);
    document.querySelector(".categories button").click();
    await waitFor(() => document.querySelector("tbody")?.textContent.includes("Alpha"));
    await click("By category");
    await waitFor(() => document.querySelector(".categories button"));
    expect(document.querySelector(".categories")).toBeTruthy();
    await click("All favorites");
    expect(document.querySelector("tbody").textContent).toContain("Alpha");
});

appTest(
    "history and queue share the main toolbar only",
    async () => {
        expect(
            document.querySelector('.bar [title="Show cards"], .bar [title="Show list"]'),
        ).toBeTruthy();
        await click("History");
        expect(document.querySelector("main nav")).toBeNull();
        expect(
            document.querySelector(".manager-rail [title=History]").getAttribute("aria-pressed"),
        ).toBe("true");
        await click("History");
        await waitFor(() => document.querySelector("h1")?.textContent.includes("Favorites"));
        expect(document.querySelector(".console .command-strip").textContent).toBe(
            "No active operations",
        );
        expect(
            document.querySelector("header [title=History], header [title=Dashboard]"),
        ).toBeNull();
        expect(
            document.querySelector(".manager-rail [title=History] .lucide-history"),
        ).toBeTruthy();
        expect(document.querySelector("header [title=Queue]").textContent.trim()).toBe("");
        await click("Settings");
        expect(document.querySelector(".manager-rail").hidden).toBe(true);
        const search = document.querySelector(".settings-nav input");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
            search,
            "Theme",
        );
        search.dispatchEvent(new Event("input", { bubbles: true }));
        await waitFor(
            () => document.querySelector(".settings section h2")?.textContent === "Appearance",
        );
        const themes = document.querySelectorAll(".theme-options button");
        expect(themes).toHaveLength(3);
        themes[2].click();
        await waitFor(() => themes[2].getAttribute("aria-pressed") === "true");
        themes[0].click();
        expect(document.querySelectorAll(".settings-nav button")).toHaveLength(1);
        expect(document.querySelectorAll("header button:not([hidden])")).toHaveLength(1);
        const { publishIssue } = await import("../src/issues");
        publishIssue("Settings", "Failed to read paths", true);
        try {
            await waitFor(() => button("Notifications"));
        } finally {
            publishIssue("Settings", "");
        }
        await click("Back");
        expect(document.querySelector(".manager-rail").hidden).toBe(false);
    },
    { favorites: true },
);

appTest(
    "hiding the current section keeps settings open and restores a visible page",
    async () => {
        await click("Settings");
        await click("Sidebar sections");
        const selector = '.settings [aria-label="Homebrew · Favorites"]';
        document.querySelector(selector).click();
        await waitFor(() => !document.querySelector("nav [title=Favorites]"));
        expect(document.querySelector(".settings")).toBeTruthy();
        await click("Back");
        await waitFor(
            () => document.querySelector("nav [aria-current=page]")?.title === "Installed",
        );
        await click("Settings");
        await click("Sidebar sections");
        document.querySelector(selector).click();
        await click("Back");
        await click("Favorites");
    },
    { favorites: true },
);

appTest(
    "background checks refresh the visible manager and ignore invalidated responses",
    async () => {
        const { readInventory, publishBackgroundInventory, forgetInventory } =
            await import("../src/global-inventory");
        await click("Mac App Store");
        await click("Updates");
        const selector = ".global-packages tbody";
        const rows = () => document.querySelector(selector)?.textContent;
        await waitFor(() => rows()?.includes("Test package"));
        const next = await readInventory("mas", undefined, true);
        next.items[0].name = "New result";
        expect(publishBackgroundInventory("mas", undefined, next)).toBe(true);
        await waitFor(() => rows()?.includes("New result"));
        const stale = await readInventory("mas", undefined, true);
        forgetInventory("mas");
        expect(publishBackgroundInventory("mas", undefined, stale)).toBe(false);
        expect(rows()).toContain("New result");
        const pip = await readInventory("pip", "/a", true);
        expect(publishBackgroundInventory("pip", "/b", pip)).toBe(false);
    },
);

appTest("pip mutations invalidate both aliases and preserve unrelated interpreters", async () => {
    const { readInventory, cachedInventory, forgetInventory } =
        await import("../src/global-inventory");
    const path = "/example/python3.15";
    // Each case repopulates the same cache after invalidation.
    for (const key of [path, undefined]) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.all([
            readInventory("pip", undefined, true),
            readInventory("pip", undefined, false),
            readInventory("pip", path, true),
            readInventory("pip", path, false),
            readInventory("pip", "/other", true),
        ]);
        forgetInventory("pip", key);
        expect(cachedInventory("pip")).toBeUndefined();
        expect(cachedInventory("pip", path)).toBeUndefined();
        expect(cachedInventory("pip", "/other")).toBeDefined();
    }
});
appTest(
    "disk access reads cached refusals until an explicit retry",
    async () => {
        await click("Settings");
        await click("Disk access");
        await waitFor(() => document.body.textContent.includes("/Volumes/Test/cache"));
        expect(document.body.textContent).toContain("Restricted");
        expect(calls.some(([cmd, a]) => cmd === "disk_access" && a.recheck)).toBe(false);
        await click("Request access");
        await waitFor(() => document.body.textContent.includes("Readable"));
        expect(calls.filter(([cmd, a]) => cmd === "disk_access" && a.recheck)).toHaveLength(1);
    },
    { enabled: ["cargo"] },
);
appTest("orange is the default and saved accent indices stay stable", async () => {
    expect(document.documentElement.dataset.accent).toBe("orange");
    await click("Settings");
    await click("Appearance");
    await click("Violet");
    expect(document.documentElement.dataset.accent).toBe("violet");
    await click("Orange");
    expect(document.documentElement.dataset.accent).toBe("orange");
});
appTest("sidebar icons match their sections", async () => {
    await waitFor(() => document.querySelector("nav [title=Favorites]"));
    for (const [section, icon] of Object.entries({
        Favorites: "star",
        Diagnostics: "stethoscope",

        Cleanup: "brush-cleaning",
        Services: "server",
        Taps: "git-branch",
    })) {
        expect(
            document.querySelector('nav [title="' + section + '"] .lucide-' + icon),
        ).toBeTruthy();
    }
});

appTest("opening filters keeps the current inventory and expanded notes mounted", async () => {
    const list = document.querySelector("tbody");
    await waitFor(() => document.querySelector("aside details.package-notes"));
    const notes = document.querySelector("aside details.package-notes");
    notes.open = true;
    const reads = calls.filter(([cmd]) => cmd === "load").length;
    await click("Filters");
    await waitFor(() => document.querySelector(".batch.filters"));
    await click("Filters");
    expect(document.querySelector("tbody")).toBe(list);
    expect(notes.isConnected && notes.open).toBe(true);
    expect(calls.filter(([cmd]) => cmd === "load")).toHaveLength(reads);
});
appTest("Mac apps compares physical copies without offering removal", async () => {
    await click("Mac apps");
    await waitFor(() => document.querySelector("tbody")?.textContent.includes("Intel only"));
    const body = document.querySelector("tbody");
    expect(body.textContent).toContain("arm64 + Intel");
    expect(body.textContent.match(/Duplicates/gu)).toHaveLength(2);
    expect(body.querySelector("button")).toBeNull();
    expect(document.querySelector(".page-header").textContent).not.toContain("Adopt apps");
    expect(document.querySelector("aside").textContent).toContain("Adopt apps");
    await click("Favorites");
});

appTest("tap contents, version-specific notes and local subscriptions", async () => {
    await click("Taps");
    expect(document.querySelector(".operations input")).toBeNull();
    await click("Add tap");
    expect(document.querySelector(".confirmation input")).toBeTruthy();
    await click("Cancel");
    await click("user/repo");
    expect(document.querySelector(".tap-details").textContent).not.toContain("foo");
    await click("Installed only");
    await click("Group by tap");
    expect(document.querySelector(".tap-details").textContent).toContain("foo");
    expect(document.querySelector(".tap-details").textContent).toContain("baz");
    await click("Installed");
    expect(document.querySelector('[data-reference="path"]').textContent).toContain(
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
    await click("Homebrew");
    await click("News");
    await waitFor(() => document.body.textContent.includes("follow its GitHub releases"));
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

test("only validated recovery settings reach native GitHub and history policies", async () => {
    const { initialize } = await import("../src/preferences.ts");
    corruptSettings = true;
    const start = calls.length;
    try {
        await expect(initialize(() => {})).rejects.toThrow("settings.previous.json");
        expect(calls.slice(start).filter(([cmd]) => cmd === "configure_preferences")).toEqual([
            [
                "configure_preferences",
                { settings: { githubCli: 0, historyLimit: 250, historyDays: 0 } },
            ],
        ]);
    } finally {
        corruptSettings = false;
    }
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
appTest("chart tabs filter both feeds without reloading", async () => {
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

appTest("one Cask can appear in a primary category and AI", async () => {
    await click("Categories");
    await waitFor(() => document.querySelectorAll(".categories button").length === 21);
    expect(button("Artificial intelligence").textContent).toContain("1");
    expect(button("Productivity").textContent).toContain("1");
    await click("Artificial intelligence");
    expect(rows()).toContain("Beta");
    expect(rows()).not.toContain("Alpha");
});

appTest("recent Casks request a 30-day window and matching installs", async () => {
    await click("Recently added");
    await waitFor(() => calls.some(([cmd, a]) => cmd === "discovery" && a.since));
    const start = calls.findLast(([cmd, a]) => cmd === "discovery" && a.since)[1].since;
    expect(Math.round((Date.now() - Date.parse(start)) / 86400000)).toBe(30);
    expect(calls.findLast(([cmd, a]) => cmd === "discovery" && a.days)[1].days).toBe(30);
});

appTest("receipt dates include terminal changes and respect package filters", async () => {
    await click("Brew changes");
    await waitFor(() => document.querySelector(".changes tbody")?.textContent.includes("one"));
    expect(document.querySelector(".changes tbody").textContent).not.toContain("two");
    await click("3 days");
    expect(document.querySelector(".changes tbody").textContent).toContain("two");
    await click("Cask");
    expect(document.querySelector(".changes tbody").textContent).not.toContain("one");
    await click("Date range");
    const dates = document.querySelectorAll(".changes .date-filter");
    expect(dates).toHaveLength(2);
    dates[0].click();
    await waitFor(() => document.querySelector(".date-picker [role=grid]"));
    expect(document.querySelectorAll(".date-picker .rdp-day_button").length).toBeGreaterThan(27);
    document.querySelector(".date-picker .rdp-selected button").click();
    await waitFor(() => !document.querySelector(".date-picker"));
    await click("Installed");
});

appTest("ecosystem order survives missing members, toggles and duplicates", async () => {
    const { orderedGroups, ecosystems } = await import("../src/components/managers.tsx");
    const active = orderedGroups(
        ["brew", "npm", "pip", "dart", "uv", "bun", "android"],
        ["pip", "pip", "invalid", "npm"],
    );
    expect(active).toEqual(["pip", "uv", "npm", "bun", "brew", "dart", "android"]);
    expect(ecosystems(active)).toEqual(["pip", "npm", "brew", "android"]);
    await click("Settings");
    const pane = document.querySelector(".settings section");
    expect(document.querySelector('.settings-nav [value="managerOrder"]')).toBeNull();
    expect([...pane.querySelectorAll("h2")].map((h) => h.textContent)).toEqual([
        "Package managers",
        "Manager order",
    ]);
    expect(pane.querySelectorAll(".order-grip > :nth-child(2)")).toHaveLength(2);
    expect(pane.querySelectorAll("[data-step]")).toHaveLength(4);
    const refresh = pane.querySelector('button[title="Check again"]');
    expect(refresh.textContent).toBe("");
    expect(refresh.getAttribute("aria-label")).toBe("Check again");
    await waitFor(() => !refresh.disabled);
    const offset = calls.length;
    refresh.click();
    await waitFor(() => calls.slice(offset).some(([cmd]) => cmd === "manager_status"));
    const go = pane.querySelector('.manager-options-grid button[value="go"]');
    await waitFor(() => !go.disabled);
    go.click();
    await waitFor(() => button("Move up · Go"));
    go.click();
    await waitFor(() => !button("Move up · Go"));
    await click("Move up · Mac App Store");
    await waitFor(() => document.querySelector(".manager-rail button[data-view]").value === "mas");
    await click("Move up · Homebrew");
    await click("Back");
});

appTest("manager groups keep separate caches and show combined update counts", async () => {
    const rail = document.querySelector(".manager-rail");
    expect(rail.firstElementChild.querySelector("button").title).toBe("Dashboard");
    expect(rail.lastElementChild.querySelector("button").title).toBe("News");
    expect([...rail.querySelectorAll("button[data-view=installed]")].map((b) => b.value)).toEqual([
        "brew",
        "mas",
    ]);
    await click("Settings");
    async function toggleManager(value) {
        const checkbox = document.querySelector(
            '.manager-options-grid button[value="' + value + '"]',
        );
        const checked = checkbox.getAttribute("aria-checked") === "true";
        checkbox.click();
        await waitFor(() => (checkbox.getAttribute("aria-checked") === "true") !== checked);
    }
    await toggleManager("uv");
    await toggleManager("npm");
    await toggleManager("bun");
    await toggleManager("cargo");
    await toggleManager("skills");
    expect(rail.querySelectorAll("button[data-view=installed]")).toHaveLength(6);
    expect(rail.querySelectorAll("img")).toHaveLength(6);
    await toggleManager("go");
    await toggleManager("dart");
    expect(rail.querySelectorAll("img")).toHaveLength(8);
    expect(calls.findLast(([cmd]) => cmd === "persist")[1].settings.enabledManagers).toContain(
        "go",
    );
    await click("Back");
    await click("Go");
    await waitFor(() => calls.some(([cmd, a]) => cmd === "inventory_global" && a.manager === "go"));
    await click("Settings");
    await toggleManager("go");
    await click("Back");
    expect(rail.querySelector('[aria-pressed="true"]').value).toBe("brew");
    await click("Mobile Development");
    await waitFor(() =>
        calls.some(([cmd, a]) => cmd === "inventory_global" && a.manager === "dart"),
    );
    async function checkGroup(name, child, previous = 0) {
        const source = rail.querySelector('[aria-label="' + name + '"]');
        source.click();
        const badge = () => source.parentElement.querySelector(".manager-count");
        if (previous) {
            await click("Bun · Installed");
        }
        await waitFor(() => badge()?.textContent === String(previous + 1));
        const cache = document.querySelector('nav [aria-label="' + child + '"] button');
        expect(cache.textContent).toContain(child + " cache");
        cache.click();
        await waitFor(() => badge()?.textContent === String(previous + 2));
        expect(source.getAttribute("aria-pressed")).toBe("true");
        expect(calls.findLast(([cmd]) => cmd === "inventory_global")[1].manager).toBe(child);
        badge().click();
        await waitFor(
            () =>
                document.querySelector('nav [aria-current="page"]')?.title === child + " · Updates",
        );
        expect(document.querySelectorAll("nav .counter")).toHaveLength(previous + 2);
    }
    await checkGroup("Python", "uvx");
    await checkGroup("JavaScript", "npx");
    await checkGroup("JavaScript", "bunx", 2);
    await waitFor(() => document.querySelector("aside")?.textContent.includes("View only"));
    expect(document.querySelector(".global-packages h1").textContent).toBe("Updates");
    expect(document.querySelector("aside .primary-actions [data-op=remove]")).toBeNull();
    await click("Homebrew");
    await waitFor(() => document.querySelector('nav [aria-current="page"]')?.title === "Installed");
});

appTest("App Store only offers an update for a confirmed new version", async () => {
    await click("Mac App Store");
    await waitFor(() => document.querySelector("aside .primary-actions [data-op=upgrade]"));
    expect(document.querySelector("aside .primary-actions [data-op=remove]")).toBeNull();
    await click("Homebrew");
});
appTest("global pip respects protected interpreters and pipx has separate actions", async () => {
    await click("Settings");
    document.querySelector('.manager-options-grid button[value="pip"]').click();
    await waitFor(() => document.querySelector('.manager-rail [aria-label="Python"]'));
    await click("Back");
    await click("Python");
    await waitFor(() => document.querySelector('button[aria-label="Python interpreter"]'));
    const inspector = document.querySelector("aside");
    expect(inspector.textContent).toContain("View only");
    expect(inspector.querySelector(".package-heading [data-op=pin]")).toBeTruthy();
    expect(inspector.querySelector("[data-op=remove], [data-op=upgrade]")).toBeNull();
    document.querySelector('nav [aria-label="pipx"] button').click();
    await waitFor(() =>
        calls.some(([cmd, a]) => cmd === "inventory_global" && a.manager === "pipx"),
    );
    await waitFor(() => document.querySelector("aside .primary-actions button"));
    expect(document.querySelector('button[aria-label="Python interpreter"]')).toBeNull();
    await click("Homebrew");
});

appTest("optional managers and explicit Ollama download confirmation", async () => {
    await click("Settings");
    const start = calls.length;
    const enable = async (key) => {
        const option = document.querySelector('.manager-options-grid button[value="' + key + '"]');
        expect(option.getAttribute("aria-checked")).toBe("false");
        option.click();
        await waitFor(() => option.getAttribute("aria-checked") === "true");
    };
    await enable("pnpm");
    await enable("mise");
    await enable("android");
    await enable("ollama");
    await click("Back");
    const visit = async (key) => {
        if (key === "pnpm" || key === "android") {
            await click(key === "pnpm" ? "JavaScript" : "Mobile Development");
            await click((key === "pnpm" ? "pnpm" : "Android SDK") + " · Installed");
        } else {
            document.querySelector('.manager-rail button[value="' + key + '"]').click();
        }
        await waitFor(() =>
            calls.some(([cmd, a]) => cmd === "inventory_global" && a.manager === key),
        );
    };
    await visit("pnpm");
    await visit("mise");
    await visit("android");
    await visit("ollama");
    await click("Download model");
    const input = document.querySelector("form.bar input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
        input,
        "qwen3:4b",
    );
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await waitFor(() => !document.querySelector("form.bar button").disabled);
    document.querySelector("form.bar button").click();
    await waitFor(() => document.querySelector(".plan pre"));
    const pulls = () =>
        calls
            .slice(start)
            .filter(([cmd, a]) => cmd === "global_action" && a.manager === "ollama")
            .map(([, a]) => a.confirmed);
    expect(pulls()).toEqual([null]);
    expect(document.querySelector(".plan pre").textContent).toBe("ollama pull qwen3:4b");
    await click("Confirm");
    expect(pulls()).toEqual([null, "ollama pull qwen3:4b"]);
    const { modelProgress } = await import("../src/components/console.tsx");
    expect(modelProgress('{"status":"pulling","completed":4,"total":10}')).toEqual({
        status: "pulling",
        percent: 40,
    });
    expect(modelProgress("partial")).toBeNull();
    await click("Homebrew");
});

appTest(
    "missing managers are disabled, partial groups work and starting Ollama is explicit",
    async () => {
        await click("Settings");
        const pnpm = document.querySelector('.manager-options-grid button[value="pnpm"]');
        await waitFor(() => pnpm.disabled);
        expect(pnpm.getAttribute("aria-checked")).toBe("false");
        expect(document.querySelector('.manager-rail button[value="pnpm"]')).toBeNull();
        expect(document.querySelector('.manager-options-grid button[value="pip"]').disabled).toBe(
            false,
        );
        expect(calls.some(([cmd]) => cmd === "start_ollama")).toBe(false);
        await waitFor(() =>
            document.querySelector('.manager-tiles button[aria-label="Install pipx"]'),
        );
        expect(
            document.querySelector('.manager-tiles button[aria-label="Install pipx"]').title,
        ).toContain("pipx 1.7");
        await click("Start Ollama");
        await waitFor(() => !button("Start Ollama"));
        expect(calls.filter(([cmd]) => cmd === "start_ollama")).toHaveLength(1);
        expect(document.querySelector(".manager-options-grid").textContent).toContain("Running");
        await click("Back");
        await click("Python");
        expect(document.querySelector('nav [aria-label="pipx"]')).toBeNull();
        await click("Homebrew");
    },
    { missing: ["pipx", "pnpm"], enabled: ["pip", "ollama"] },
);

appTest(
    "settings preview and confirmation unlock a newly detected manager without enabling it",
    async () => {
        await click("Settings");
        await click("Install pnpm");
        await waitFor(() => document.querySelector(".confirmation pre"));
        expect(document.querySelector(".confirmation pre").textContent).toBe(
            "brew install --formula homebrew/core/pnpm",
        );
        await click("Cancel");
        expect(calls.some(([cmd]) => cmd === "install_manager")).toBe(false);
        await click("Install pnpm");
        await click("Confirm");
        const option = document.querySelector('.manager-options-grid button[value="pnpm"]');
        await waitFor(() => !option.disabled);
        expect(calls.filter(([cmd]) => cmd === "install_manager")).toEqual([
            [
                "install_manager",
                {
                    manager: "pnpm",
                    version: "11",
                    confirmed: "brew install --formula homebrew/core/pnpm",
                },
            ],
        ]);
        expect(option.getAttribute("aria-checked")).toBe("false");
        expect(button("Install pnpm")).toBeUndefined();
        option.click();
        await waitFor(() => option.getAttribute("aria-checked") === "true");
        await click("Back");
    },
    { missing: ["pnpm"] },
);

appTest(
    "settings display installed versions for individual and grouped managers",
    async () => {
        await click("Settings");
        const grid = document.querySelector(".manager-options-grid");
        const row = (key) => grid.querySelector('button[value="' + key + '"]').closest("label");
        await waitFor(() => row("brew").textContent.includes("7.0.22"));
        expect(row("npm").textContent).toContain("npm 12.2.3");
        expect(row("npm").textContent).toContain("npx 12.2.4");
        expect(row("pip").textContent).toContain("Python 3.15.0");
        expect(row("pip").textContent).toContain("pip 26.1");
        expect(row("ollama").textContent).toContain("0.40.25");
        expect(row("ollama").textContent).toContain("Running");
        expect(row("pnpm").textContent).toContain("11.0.0");
        expect(row("go").textContent).toContain("Installed");
        await click("Back");
    },
    { running: true },
);

appTest(
    "returning to a manager reuses its pending read and keeps cached rows visible",
    async () => {
        const index = calls.length;
        delayedMas = Promise.withResolvers();
        await click("Mac App Store");
        await waitFor(() =>
            document.querySelector(".global-packages tbody")?.textContent.includes("Test package"),
        );
        await click("Homebrew");
        await click("Mac App Store");
        await waitFor(() =>
            document.querySelector(".global-packages tbody")?.textContent.includes("Test package"),
        );
        expect(
            calls
                .slice(index)
                .filter(([cmd, a]) => cmd === "inventory_global" && a.manager === "mas"),
        ).toHaveLength(1);
        await click("Settings");
        await click("Back");
        await click("Homebrew");
        delayedMas.resolve({ items: [], notice: "" });
        delayedMas = undefined;
        await Bun.sleep(30);
        expect(document.querySelector("tbody").textContent).toContain("Alpha");
    },
    { cachedMas: true },
);

appTest(
    "a Cask transfer allows navigation and a confirmed second job runs once, in order",
    async () => {
        slowInstall = Promise.withResolvers();
        const offset = calls.length;
        const changes = () =>
            calls
                .slice(offset)
                .filter(([cmd]) => cmd === "change")
                .map(([, args]) => args.id);
        await click("All packages");
        await waitFor(() => document.querySelector('tr[data-id="true:beta"]'));
        document.querySelector('tr[data-id="true:beta"]').click();
        const body = document.body;
        const primary = () => body.querySelector("aside .primary-actions button");
        await waitFor(() => primary()?.textContent === "Install" && !primary().disabled);
        primary().click();
        await waitFor(() => changes().length === 1);
        expect(primary().disabled).toBe(true);
        await click("Mac App Store");
        expect(
            document.querySelector('.manager-rail [value="brew"]').getAttribute("aria-busy"),
        ).toBe("true");
        await click("Settings");
        await click("Back");
        await click("Homebrew");
        await click("Updates");
        await waitFor(() => primary()?.textContent === "Update" && !primary().disabled);
        primary().click();
        await waitFor(() => document.querySelector(".confirmation"));
        await click("Cancel");
        expect(changes()).toEqual(["beta"]);
        primary().click();
        await click("Add to queue");
        expect(changes()).toEqual(["beta"]);
        expect(primary().disabled).toBe(true);
        await click("Queue");
        await waitFor(() => document.querySelectorAll(".operation-queue .queue-row").length >= 2);
        expect(document.querySelector(".operation-queue").textContent).toContain("Waiting");
        await click("Remove from queue · Update · Alpha");
        expect(primary().disabled).toBe(false);
        await click("Queue");
        primary().click();
        await click("Add to queue");
        await click("Settings");
        slowInstall.resolve();
        await waitFor(() => changes().length === 2 && !document.querySelector(".manager-running"));
        expect(changes()).toEqual(["beta", "alpha"]);
        expect(document.querySelector(".settings")).toBeTruthy();
        await click("Back");
    },
);

appTest(
    "a failed model pull releases the next Cask and keeps the failure in queue history",
    async () => {
        delayedModel = Promise.withResolvers();
        const offset = calls.length;
        await click("Ollama");
        await click("Download model");
        const input = document.querySelector("form.bar input");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
            input,
            "qwen3:4b",
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await waitFor(() => !document.querySelector("form.bar button").disabled);
        await click("Homebrew");
        await click("Ollama");
        await click("Download model");
        await waitFor(() => document.querySelector("form.bar input")?.value === "qwen3:4b");
        await waitFor(() => !document.querySelector("form.bar button").disabled);
        document.querySelector("form.bar button").click();
        await click("Confirm");
        await click("Homebrew");
        expect(
            document
                .querySelector('.manager-rail button[value="ollama"]')
                .getAttribute("aria-busy"),
        ).toBe("true");
        await click("All packages");
        await waitFor(() => document.querySelector('tr[data-id="true:beta"]'));
        document.querySelector('tr[data-id="true:beta"]').click();
        await waitFor(
            () =>
                document.querySelector("aside .primary-actions button")?.textContent === "Install",
        );
        document.querySelector("aside .primary-actions button").click();
        await click("Add to queue");
        expect(calls.slice(offset).some(([cmd]) => cmd === "change")).toBe(false);
        await click("Settings");
        await waitFor(() => document.querySelector(".command-strip")?.textContent.includes("25%"));
        expect(document.querySelectorAll(".console")).toHaveLength(1);
        expect(document.querySelector("button.command-strip")).toBeNull();
        const trigger = button("Command output");
        expect(trigger.textContent).toBe("");
        trigger.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true }));
        await waitFor(() =>
            document
                .querySelector(".command-output pre")
                ?.textContent.includes("ollama pull qwen3:4b"),
        );
        await click("Command output");
        const { cachedInventory } = await import("../src/global-inventory");
        expect(cachedInventory("ollama")).toBeDefined();
        delayedModel.reject(new Error("offline"));
        delayedModel = undefined;
        await waitFor(
            () =>
                calls.slice(offset).some(([cmd]) => cmd === "change") &&
                !document.querySelector(".manager-running"),
        );
        await click("Back");
        await click("Queue");
        await waitFor(() => document.querySelector(".operation-queue"));
        const history = document.querySelector(".operation-queue").textContent;
        expect(cachedInventory("ollama")).toBeUndefined();
        expect(history).toContain("ollama pull qwen3:4b");
        expect(history).toContain("Failed");
        await click("Queue");
    },
    { enabled: ["ollama"], running: true },
);

test("a held queue lets the user remove even its first waiting package", async () => {
    const { createRoot } = await import("react-dom/client");
    const { createElement } = await import("react");
    const { useOperationQueue } = await import("../src/components/operation-queue.tsx");
    const root = createRoot(document.createElement("div"));
    let queue;
    function Probe({ held }) {
        queue = useOperationQueue(held);
        return null;
    }
    root.render(createElement(Probe, { held: true }));
    await waitFor(() => queue);
    const ran = [];
    queue.submit({
        manager: "brew",
        keys: ["alpha"],
        title: "Alpha",
        run: async () => ran.push("alpha"),
    });
    await waitFor(() => queue.state.prompt);
    queue.accept();
    await waitFor(() => queue.state.jobs.length === 1);
    expect(queue.current).toBeUndefined();
    queue.remove({ currentTarget: { value: "alpha" } });
    await waitFor(() => queue.state.jobs.length === 0);
    root.render(createElement(Probe, { held: false }));
    await Bun.sleep(35);
    expect(ran).toEqual([]);
    root.unmount();
});

test("shared inventory cache deduplicates reads and ignores responses from invalidated generations", async () => {
    const { InventoryCache } = await import("../src/inventory-cache.ts");
    const cache = new InventoryCache();
    const old = Promise.withResolvers();
    const pending = cache.read("pip", () => old.promise);
    expect(cache.read("pip", () => Promise.resolve("unexpected"))).toBe(pending);
    cache.invalidate("pip");
    await cache.read("pip", () => Promise.resolve("new"));
    old.resolve("stale");
    await pending;
    expect(cache.get("pip")).toBe("new");
    await expect(cache.read("brew", () => Promise.reject(new Error("busy")))).rejects.toThrow(
        "busy",
    );
    expect(await cache.read("brew", () => Promise.resolve("retry"), false)).toBe("retry");
    expect(cache.get("brew")).toBeUndefined();
});
test("windowed tables render the full viewport including the last package", async () => {
    const { rowRange } = await import("../src/components/inventory-list.tsx");
    expect(rowRange(3, 0, 640, 54)).toEqual([0, 3]);
    const [start, end] = rowRange(10000, 54000, 540, 54);
    expect(start).toBeLessThanOrEqual(1000);
    expect(end).toBeGreaterThanOrEqual(1010);
    expect(end - start).toBeLessThan(30);
    expect(rowRange(10000, 539460, 540, 54)[1]).toBe(10000);
});

appTest("icon actions expose names, hover titles and dismissible keyboard hints", async () => {
    const queue = document.querySelector("header .queue-trigger");
    expect(queue.title).toBe("Queue");
    for (const item of document.querySelectorAll("header button[data-size^=icon]")) {
        expect(item.title).toBeTruthy();
        expect(item.getAttribute("aria-label")).toBeTruthy();
    }
    queue.blur();
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    queue.focus();
    await waitFor(() => document.querySelector('[role="tooltip"]')?.textContent === "Queue", 15);
    document.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await waitFor(() => !document.querySelector('[role="tooltip"]'), 15);
    queue.blur();
});

test("tap addresses normalize GitHub repository URLs without trusting other hosts", async () => {
    const { tapName } = await import("../src/tap-packages.ts");
    expect(tapName("alice/tools")).toBe("alice/tools");
    expect(tapName("https://github.com/alice/homebrew-tools.git/")).toBe("alice/tools");
    for (const input of [
        "https://github.com.fake/alice/tools",
        "--help/tools",
        "owner/..",
        "https://github.com/user/foo/bar",
        "http://github.com/x/y",
        "https://github.com/a/notatap",
    ]) {
        expect(tapName(input)).toBe("");
    }
});

test("restore authorization runs once per group and denial cancels its remaining jobs", async () => {
    const { createRoot } = await import("react-dom/client");
    const { createElement } = await import("react");
    const { useOperationQueue } = await import("../src/components/operation-queue.tsx");
    const root = createRoot(document.createElement("div"));
    let queue;
    let allowed = false;
    const callsMade = [];
    const check = async (guard, python) => {
        callsMade.push(python);
        if (!allowed) {
            throw new Error("denied");
        }
    };
    function Probe() {
        queue = useOperationQueue(false, check);
        return null;
    }
    root.render(createElement(Probe));
    await waitFor(() => queue);
    function submit() {
        const group = {};
        queue.submit(
            ["one", "two"].map((id) => ({
                manager: "brew",
                guard: "restore",
                snapshotPython: "/python-a",
                keys: [id],
                group,
                title: id,
                run: async () => callsMade.push(id),
            })),
        );
    }
    submit();
    await waitFor(() => queue.state.recent.length === 1);
    expect(callsMade).toEqual(["/python-a"]);
    expect(queue.state.jobs).toHaveLength(0);
    allowed = true;
    submit();
    await waitFor(() => queue.state.recent.length === 3);
    expect(callsMade).toEqual(["/python-a", "/python-a", "one", "two"]);
    root.unmount();
});

test("restore previews construct one data-only Brewfile directive without running commands", async () => {
    const { preview } = await import("../src/restore.ts");
    const available = new Set(["brew"]);
    const demo = {
        manager: "brew",
        id: "demo",
        source: "homebrew/cask",
        cask: true,
        version: "1.0",
    };
    const index = calls.length;
    expect(await preview([demo], { items: [], available })).toMatchObject([
        { input: 'cask "demo"', command: "brew install --cask demo" },
    ]);
    expect(await preview([demo], { items: [demo], available })).toEqual([]);
    expect(await preview([{ ...demo, source: "untrusted/tap" }], { items: [], available })).toEqual(
        [],
    );
    expect(calls.slice(index).some(([cmd]) => cmd === "tool")).toBe(false);
});

test("library cannot save the previous inventory while a fresh snapshot is pending", async () => {
    const { createRoot } = await import("react-dom/client");
    const { createElement } = await import("react");
    const { default: Library } = await import("../src/components/package-library");
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    const props = { lang: 0, ids: ["mas"], installed: [] };
    const render = (busy) => root.render(createElement(Library, { ...props, busy }));
    const snapshot = () => box.querySelector('button[value="snapshot"]');
    try {
        render(false);
        await waitFor(() => snapshot());
        const field = box.querySelector('input[placeholder="Name"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
            field,
            "sample",
        );
        field.dispatchEvent(new Event("input", { bubbles: true }));
        await waitFor(() => !snapshot().disabled);
        render(true);
        await waitFor(() => snapshot().disabled);
        delayedMas = Promise.withResolvers();
        render(false);
        await Bun.sleep(50);
        expect(snapshot().disabled).toBe(true);
        delayedMas.resolve({ items: [], notice: "" });
        await waitFor(() => !snapshot().disabled);
    } finally {
        delayedMas = undefined;
        root.unmount();
        box.remove();
    }
});

test("reopening the library keeps the saved version of the built-in collection", async () => {
    const { createRoot } = await import("react-dom/client");
    const { createElement } = await import("react");
    const { default: Library } = await import("../src/components/package-library");
    const { saved, save } = await import("../src/preferences");
    const { makeSet } = await import("../src/package-set");
    const previous = saved("packageSets");
    const box = document.createElement("div");
    const root = createRoot(box);
    try {
        save("packageSets", [
            makeSet("Graphics & Design", "collection", [
                {
                    manager: "brew",
                    source: "homebrew/cask",
                    cask: true,
                    id: "custom-editor",
                    version: "",
                },
            ]),
        ]);
        root.render(createElement(Library, { lang: 0, ids: ["brew"], installed: [], busy: false }));
        await waitFor(() => box.querySelector(".library-grid .setting"));
        expect(box.textContent).toContain("custom-editor");
        expect(box.textContent).not.toContain("inkscape");
    } finally {
        root.unmount();
        save("packageSets", previous);
    }
});

test("each skills location has its own Finder control", async () => {
    const { createRoot } = await import("react-dom/client");
    const { createElement } = await import("react");
    const { PackageReference } = await import("../src/components/package-reference");
    const box = document.createElement("div");
    const root = createRoot(box);
    try {
        const paths = ["/home/.agents/skills/example", "/home/.codex/skills/example"];
        root.render(
            createElement(PackageReference, {
                manager: "skills",
                id: "example",
                lang: 0,
                path: paths.join("\n"),
            }),
        );
        await waitFor(() => box.querySelector("code"));
        expect(
            [...box.querySelectorAll('[data-reference="path"] code')].map((el) => el.textContent),
        ).toEqual(paths);
    } finally {
        root.unmount();
    }
});

test("aborted automatic checks do not consume the next package or catalog interval", async () => {
    const { check } = await import("../src/use-checks");
    const { saved, saveSettings } = await import("../src/preferences");
    const previous = { packageCheck: saved("packageCheck"), catalogCheck: saved("catalogCheck") };
    const last = { appCheck: Date.now(), packageCheck: 0, catalogCheck: 0 };
    const controller = new AbortController();
    const running = { current: false };
    let loads = 0;
    const tick = (signal) =>
        check(
            false,
            signal,
            last,
            running,
            ["mas", "brew"],
            async () => {
                loads++;
            },
            false,
            () => {},
            0,
        );
    try {
        saveSettings({ packageCheck: 2, catalogCheck: 2 });
        delayedMas = Promise.withResolvers();
        const pendingCheck = tick(controller.signal);
        controller.abort();
        delayedMas.resolve({ items: [], notice: "" });
        await pendingCheck;
        expect(last.packageCheck).toBe(0);
        expect(last.catalogCheck).toBe(0);
        await tick(new AbortController().signal);
        expect(loads).toBe(1);
        expect(last.packageCheck).toBeGreaterThan(0);
        expect(last.catalogCheck).toBeGreaterThan(0);
    } finally {
        delayedMas = undefined;
        saveSettings(previous);
    }
});

test("a remote category change invalidates the proposed command", async () => {
    const { createRoot } = await import("react-dom/client");
    const { createElement } = await import("react");
    const { default: Remote } = await import("../src/components/remote");
    const { saved, save } = await import("../src/preferences");
    const previous = saved("remoteHosts");
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    try {
        save("remoteHosts", ["test.invalid"]);
        root.render(createElement(Remote, { lang: 0 }));
        const find = (text) =>
            [...box.querySelectorAll("button")].find((b) => b.textContent.startsWith(text));
        await waitFor(() => find("Connect"));
        find("Connect").click();
        await waitFor(() => box.querySelector('input[type="search"]'));
        const input = box.querySelector('input[type="search"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
            input,
            "demo",
        );
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await waitFor(() => !find("Preview").disabled);
        find("Preview").click();
        await waitFor(() => box.querySelector(".plan"));
        const choice = box.querySelector('[role="combobox"]');
        choice.dispatchEvent(new win.KeyboardEvent("keydown", { key: "c", bubbles: true }));
        await waitFor(() => choice.textContent.includes("Cask"));
        expect(box.querySelector(".plan")).toBeNull();
    } finally {
        root.unmount();
        box.remove();
        save("remoteHosts", previous);
    }
});

test("a queued skill check survives leaving and reopening the page", async () => {
    const { createRoot } = await import("react-dom/client");
    const { createElement } = await import("react");
    const { GlobalPackages } = await import("../src/components/global");
    const { forgetInventory } = await import("../src/global-inventory");
    const box = document.body.appendChild(document.createElement("div"));
    const root = createRoot(box);
    let job;
    const props = {
        manager: "skills",
        view: "updates",
        lang: 0,
        side: true,
        reserved: new Set(),
        siblings: [],
        following: [],
        reveal: () => {},
        reportUpdates: () => {},
        submit: (v) => {
            job = v;
        },
    };
    const find = (text) =>
        [...box.querySelectorAll("button")].find((b) => b.textContent.trim() === text);
    try {
        root.render(createElement(GlobalPackages, props));
        await waitFor(() => find("Check for updates") && !find("Check for updates").disabled);
        find("Check for updates").click();
        await waitFor(() => find("Confirm"));
        find("Confirm").click();
        await waitFor(() => job);
        root.render(null);
        await waitFor(() => !box.firstChild);
        await job.run();
        root.render(createElement(GlobalPackages, props));
        await waitFor(() => find("Check for updates") && !find("Check for updates").disabled);
        expect(box.querySelector("tbody")?.textContent).toContain("Test package");
    } finally {
        root.unmount();
        box.remove();
        forgetInventory("skills");
    }
});

appTest(
    "unavailable custom paths do not trigger duplicate manager installation offers",
    async () => {
        await click("Settings");
        await waitFor(() => calls.some(([cmd]) => cmd === "manager_offers"));
        expect(calls.findLast(([cmd]) => cmd === "manager_offers")[1].missing).not.toContain(
            "pnpm",
        );
        const row = document
            .querySelector('.manager-options-grid button[value="pnpm"]')
            .closest("label");
        expect(row.textContent).toContain("Local paths");
    },
    { missing: ["pnpm"], invalidPaths: ["pnpm"] },
);

appTest(
    "opening a dependency clears the tag that would hide it",
    async () => {
        const selector = '[role="combobox"][aria-label="Tags"]';
        await waitFor(() => document.querySelector(selector));
        document
            .querySelector(selector)
            .dispatchEvent(new win.KeyboardEvent("keydown", { key: "#", bubbles: true }));
        await waitFor(() => document.querySelector(selector)?.textContent.includes("#Work"));
        const dependency = 'aside .relation [data-id="false:libdemo"]';
        await waitFor(() => document.querySelector(dependency));
        document.querySelector(dependency).click();
        await waitFor(() =>
            document.querySelector('tr[data-id="false:libdemo"][data-state="selected"]'),
        );
        expect(document.querySelector(selector).textContent).not.toContain("#Work");
    },
    { tagged: true },
);

appTest(
    "settings keep sidebar choices independent, group appearance and expose tag editing",
    async () => {
        await click("Settings");
        const tab = async (key) => {
            document.querySelector('.settings-nav [value="' + key + '"]').click();
            await waitFor(() => document.querySelector('[data-page="' + key + '"]'));
        };
        await tab("appearance");
        expect(document.querySelector('.settings-nav [value="interface"]')).toBeNull();
        expect(document.querySelector(".settings .segments")).toBeTruthy();
        await tab("sidebarSections");
        const pane = document.querySelector(".settings");
        const item = (key) => pane.querySelector('.settings-grid button[value="' + key + '"]');
        expect(item("mas:news")).toBeNull();
        item("mas:favorites").click();
        await waitFor(() => item("mas:favorites").getAttribute("aria-checked") === "false");
        expect(item("favorites").getAttribute("aria-checked")).toBe("true");
        await tab("security");
        await waitFor(() => item("launch").getAttribute("aria-checked") === "true");
        expect(item("removal").getAttribute("aria-checked")).toBe("false");
        item("removal").click();
        await waitFor(() => item("removal").getAttribute("aria-checked") === "true");
        expect(item("launch").getAttribute("aria-checked")).toBe("true");
        expect(document.querySelectorAll(".settings-grid label small")).toHaveLength(6);
        await tab("tags");
        await waitFor(() => document.querySelector(".tag-cloud button"));
        document.querySelector(".tag-cloud button").click();
        await waitFor(() => document.querySelector(".settings form input").value === "Work");
        await tab("github");
        await waitFor(() => calls.some(([cmd]) => cmd === "github_status"));
        expect(calls.some(([cmd]) => cmd === "github_login")).toBe(false);
        await click("Sign in to GitHub");
        expect(calls.filter(([cmd]) => cmd === "github_login")).toHaveLength(1);
        await waitFor(() =>
            document.querySelector(".settings section").textContent.includes("@octo-example"),
        );
        expect(document.querySelector(".settings section").textContent).not.toContain(
            "gh auth login",
        );
        window.dispatchEvent(new Event("focus"));
        await waitFor(() =>
            document.querySelector(".settings section").textContent.includes("Signed in"),
        );
        expect(
            document
                .querySelector(".settings section [role=checkbox]")
                .getAttribute("aria-checked"),
        ).toBe("true");
        await click("Back");
    },
    { tagged: true },
);

appTest(
    "local paths select the same global Python that pip inspects",
    async () => {
        await click("Settings");
        await click("Local paths");
        await waitFor(() => document.querySelectorAll(".python-paths button").length === 3);
        const content = document.querySelector(".settings section").textContent;
        expect(content).toContain("~/.cargo/bin/cargo");
        expect(content).toContain("/Users/demo2/go");
        document.querySelector('.python-paths [value="/example/python3.13"]').click();
        await waitFor(() => defaultPython === "/example/python3.13");
        await click("Back");
        await click("Settings");
        await click("Local paths");
        await waitFor(() =>
            document.querySelector(
                '.python-paths [value="/example/python3.13"][aria-pressed="true"]',
            ),
        );
        await click("Back");
        await click("Python");
        await waitFor(
            () =>
                document.querySelector('button[aria-label="Python interpreter"]')?.title ===
                "/example/python3.13",
        );
        await click("Homebrew");
    },
    { enabled: ["pip"] },
);

appTest(
    "manager metadata survives tab switches and refresh bypasses its cache",
    async () => {
        await click("Settings");
        await waitFor(() =>
            document.querySelector(".manager-options-grid")?.textContent.includes("7.0.22"),
        );
        const before = calls.length;
        await click("Appearance");
        await click("Package managers");
        await click("Back");
        await click("Settings");
        await waitFor(() =>
            document.querySelector(".manager-options-grid")?.textContent.includes("7.0.22"),
        );
        expect(
            calls
                .slice(before)
                .filter(([cmd]) =>
                    ["manager_status", "manager_versions", "manager_offers"].includes(cmd),
                ),
        ).toHaveLength(0);
        document.querySelector(".manager-options-heading button").click();
        await waitFor(() => calls.slice(before).some(([cmd]) => cmd === "manager_versions"));
        await click("Back");
    },
    { missing: ["pnpm"] },
);

appTest("preferences migration finishes before the first executable probe", async () => {
    await waitFor(() => calls.some(([name]) => name === "manager_status"));
    const names = calls.map(([name]) => name);
    expect(names.indexOf("preferences")).toBeGreaterThanOrEqual(0);
    expect(names.indexOf("manager_status")).toBeGreaterThan(names.indexOf("configure_preferences"));
    expect(names.indexOf("configure_preferences")).toBeGreaterThan(names.indexOf("preferences"));
});

appTest("select filtered excludes an already queued Homebrew update", async () => {
    slowInstall = Promise.withResolvers();
    try {
        await click("All packages");
        await waitFor(() => document.querySelector('tr[data-id="true:beta"]'));
        document.querySelector('tr[data-id="true:beta"]').click();
        const body = document.body;
        const primary = () => body.querySelector("aside .primary-actions button");
        await waitFor(() => primary()?.textContent === "Install" && !primary().disabled);
        primary().click();
        await waitFor(() => calls.some(([cmd, a]) => cmd === "change" && a.id === "beta"));
        await click("Updates");
        await waitFor(() => primary()?.textContent === "Update" && !primary().disabled);
        primary().click();
        await click("Add to queue");
        await waitFor(() => primary().disabled);
        expect(button("Select filtered").disabled).toBe(true);
    } finally {
        slowInstall.resolve();
    }
});
test("automatic metadata skips local pip installations", async () => {
    const { createElement } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { GlobalMetadata } = await import("../src/components/global-metadata");
    const root = createRoot(document.createElement("div"));
    const entry = {
        name: "private-demo",
        id: "private-demo",
        managed: false,
        upgradable: false,
        current: "1",
        path: "/tmp/demo",
        detail: "example",
    };
    const offset = calls.length;
    try {
        root.render(
            createElement(GlobalMetadata, {
                manager: "pip",
                item: entry,
                lang: 0,
                following: [],
                toggle: () => {},
            }),
        );
        await new Promise((resolve) => setTimeout(resolve, 350));
        expect(
            calls
                .slice(offset)
                .some(([name, args]) => name === "registry_info" && args.name === "private-demo"),
        ).toBe(false);
    } finally {
        root.unmount();
    }
});

test("a successful automatic retry clears the queue notification", async () => {
    const { createRoot } = await import("react-dom/client");
    const { createElement } = await import("react");
    const { useOperationQueue, QueueBar } = await import("../src/components/operation-queue");
    const { useIssues } = await import("../src/issues");
    let queue, issues;
    function Test() {
        queue = useOperationQueue(false, async () => {});
        issues = useIssues();
        return createElement(QueueBar, { queue, lang: 0, hidden: true });
    }
    const root = createRoot(document.createElement("div"));
    try {
        root.render(createElement(Test));
        await waitFor(() => queue);
        const second = Promise.withResolvers();
        let attempt = 0;
        queue.submit({
            manager: "npm",
            keys: ["demo-retry"],
            attempts: 1,
            title: "demo-retry",
            run: async () => {
                if (!attempt++) {
                    throw Error("offline");
                }
                await second.promise;
            },
        });
        await waitFor(() => Object.keys(issues).some((i) => i.includes("demo-retry")));
        second.resolve();
        await waitFor(() => queue.state.recent.length === 2);
        await waitFor(() => !Object.keys(issues).some((i) => i.includes("demo-retry")), 20);
    } finally {
        root.unmount();
    }
});

appTest(
    "dashboard maintenance views inspect tools and disk without confirming any changes",
    async () => {
        await click("Dashboard");
        await click("Update center");
        await waitFor(() => button("Major"));
        await click("Manager health");
        await waitFor(() => calls.some(([cmd]) => cmd === "manager_paths"));
        await click("Command conflicts");
        await waitFor(() => calls.some(([cmd]) => cmd === "command_conflicts"));
        await click("Free up space");
        const start = calls.length;
        await click("Analyze disk use");
        await waitFor(() =>
            calls.slice(start).some(([cmd, args]) => cmd === "tool" && args.tool === "autoremove"),
        );
        const requests = calls.slice(start);
        expect(requests.some(([cmd]) => cmd === "space_candidates")).toBe(true);
        expect(
            requests
                .filter(([cmd]) => cmd === "tool")
                .map(([, args]) => [args.tool, args.confirmed]),
        ).toEqual([
            ["cleanup", null],
            ["autoremove", null],
        ]);
        expect(
            requests.some(([cmd]) =>
                ["manage", "change", "upgrade_selected", "global_action"].includes(cmd),
            ),
        ).toBe(false);
    },
);

appTest("the last manager appears in the update center without switching tabs", async () => {
    const { forgetInventory } = await import("../src/global-inventory");
    forgetInventory("mas");
    await click("Dashboard");
    await click("Update center");
    await waitFor(() =>
        document.querySelector(".maintenance-row button[aria-label='Test package']"),
    );
    expect(document.querySelector(".dashboard").textContent).toContain("Mac App Store");
});

appTest(
    "dashboard retains the filter and selection across settings and counts hidden items",
    async () => {
        await click("Dashboard");
        await click("Update center");
        await waitFor(() => document.querySelector('.maintenance-row button[aria-label="Alpha"]'));
        document.querySelector('.maintenance-row button[aria-label="Alpha"]').click();
        await click("Major");
        await waitFor(
            () =>
                document.querySelector(".dashboard")?.textContent.includes("Hidden by filter · 1"),
            20,
        );
        await click("Settings");
        await click("Back");
        await waitFor(() =>
            document.querySelector(".dashboard")?.textContent.includes("Hidden by filter · 1"),
        );
        expect(button("Major").getAttribute("aria-pressed")).toBe("true");
        expect(document.querySelector('[role="dialog"]')).toBeNull();
    },
);
test("queue reports a retried installation once", async () => {
    const { createElement } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { useOperationQueue } = await import("../src/components/operation-queue");
    let queue;
    function View() {
        queue = useOperationQueue(false, async () => {});
        return null;
    }
    const root = createRoot(document.createElement("div"));
    let runs = 0;
    try {
        root.render(createElement(View));
        await waitFor(() => queue);
        queue.submit({
            manager: "npm",
            keys: ["retry"],
            attempts: 1,
            intents: [{ id: "demo", op: "install" }],
            title: "install demo",
            run: async () => {
                if (!runs++) {
                    throw Error("offline");
                }
            },
        });
        await waitFor(() => queue.state.recent.length === 2);
        expect(queue.state.results.map((r) => r.state)).toEqual(["done"]);
    } finally {
        root.unmount();
    }
});
test("history distinguishes empty search from empty journal", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { OperationHistory } = await import("../src/components/operation-history");
    const markup = renderToStaticMarkup(
        createElement(OperationHistory, {
            history: [],
            lang: 0,
            filtered: true,
            reset: () => {},
            side: false,
            loading: false,
            pick: () => {},
        }),
    );
    expect(markup).toContain("No matches");
    expect(markup).not.toContain("No operations yet");
});

appTest("walkthrough shared stars show their state and remove immediately", async () => {
    document.querySelector("tbody .star").click();
    await click("Shared favorites");
    await waitFor(() => document.querySelector(".library-row"));
    const star = document.querySelector(".library-row .star[aria-pressed=true]");
    expect(star?.title).toBe("Remove from favorites · Alpha");
    star.click();
    await waitFor(() => !document.querySelector(".library-row"));
});

appTest("walkthrough category navigation supports back and sidebar reentry", async () => {
    await click("Categories");
    const enter = async () => {
        await waitFor(() => document.querySelector(".categories button"));
        document.querySelector(".categories button").click();
        await waitFor(() => !document.querySelector(".categories"));
    };
    await enter();
    const back = document.querySelector('.page-header [aria-label="Back"]');
    expect(back).toBeTruthy();
    back.click();
    await enter();
    await click("Categories");
    await waitFor(() => document.querySelector(".categories button"));
});

test("walkthrough Android rechecks without upgrading an unchanged package", async () => {
    const { createRoot } = await import("react-dom/client");
    const { createElement } = await import("react");
    const { PackageControls } = await import("../src/components/global-controls");
    const box = document.createElement("div");
    const root = createRoot(box);
    const checks = [];
    const actions = [];
    const render = (latest) =>
        root.render(
            createElement(PackageControls, {
                manager: "android",
                lang: 0,
                installed: true,
                disabled: false,
                focus: "tools",
                entry: { id: "tools", current: "1", latest, managed: true, upgradable: !!latest },
                run: (op) => actions.push(op),
                checkUpdates: () => checks.push(true),
            }),
        );
    try {
        render("");
        await waitFor(() => box.querySelector("button"));
        expect(box.querySelector("button").textContent).toBe("Check for updates");
        box.querySelector("button").click();
        expect(checks).toEqual([true]);
        expect(actions).toEqual([]);
        render("2");
        await waitFor(() => box.querySelector("[data-op=upgrade]"));
        box.querySelector("[data-op=upgrade]").click();
        expect(actions).toEqual(["upgrade"]);
    } finally {
        root.unmount();
    }
});

appTest(
    "walkthrough delete empty and assigned tags without affecting packages",
    async () => {
        await click("Settings");
        await click("Tags");
        const field = document.querySelector(".settings form input");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
            field,
            "Unused",
        );
        field.dispatchEvent(new Event("input", { bubbles: true }));
        await waitFor(() => !document.querySelector(".settings form button").disabled);
        document.querySelector(".settings form button").click();
        await waitFor(() => document.querySelector(".tag-cloud").textContent.includes("Unused"));
        const cloud = document.querySelector(".tag-cloud");
        const drop = (tag) =>
            cloud.querySelector('[aria-label="Delete tag everywhere · ' + tag + '"]');
        expect(drop("Unused")).toBeTruthy();
        drop("Unused").click();
        await waitFor(() => !drop("Unused"));
        expect(document.querySelector("[role=dialog]")).toBeNull();
        drop("Work").click();
        await waitFor(() => document.querySelector("[role=dialog]"));
        expect(document.querySelector("[role=dialog]").textContent).toContain("1");
        await click("Cancel");
        drop("Work").click();
        await waitFor(() => document.querySelector("[role=dialog]"));
        document.querySelector(".review-footer button:last-child").click();
        await waitFor(() => !drop("Work"));
        const { saved } = await import("../src/preferences");
        expect(saved("annotations").tags).toEqual([]);
        expect(saved("annotations").entries["brew:false:alpha"]?.tags ?? []).toEqual([]);
        expect(calls.some(([cmd]) => cmd === "manage")).toBe(false);
    },
    { tagged: true },
);

appTest(
    "walkthrough collections can be renamed and deleted separately from snapshots",
    async () => {
        await click("Settings");
        await waitFor(() => document.querySelector(".settings-nav"));
        expect(document.querySelector('.settings-nav [value="collections"]')).toBeTruthy();
        await click("Collections");
        await waitFor(() => document.querySelector('.settings button[value="collection"]'));
        const name = async (value) => {
            const field = document.querySelector('input[placeholder="Name"]');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(
                field,
                value,
            );
            field.dispatchEvent(new Event("input", { bubbles: true }));
            await waitFor(
                () => !document.querySelector('.settings button[value="collection"]').disabled,
            );
        };
        await name("Personal");
        await click("Create collection");
        await click("Rename");
        await name("Personal tools");
        await click("Save");
        await waitFor(
            () => document.querySelector(".library-grid h2")?.textContent === "Personal tools",
        );
        await click("Snapshots");
        await waitFor(() => document.querySelector('.settings button[value="snapshot"]'));
        expect(document.querySelector(".settings section").textContent).not.toContain(
            "Personal tools",
        );
        await click("Collections");
        await click("Personal tools");
        await click("Delete from library");
        await waitFor(() => document.querySelector(".review-footer"));
        document.querySelector(".review-footer button:last-child").click();
        await waitFor(
            () =>
                !document.querySelector(".settings section").textContent.includes("Personal tools"),
        );
        const { saved } = await import("../src/preferences");
        expect(saved("packageSets").some((s) => s.name.startsWith("Personal"))).toBe(false);
    },
);

test("walkthrough short searches rank names before descriptions and keep installed Casks", async () => {
    const { createElement } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { useBrewFilter } = await import("../src/brew-filter");
    const { useGlobalRows } = await import("../src/components/use-global-rows");
    const box = document.createElement("div");
    const root = createRoot(box);
    const packages = [
        { ...pkg, name: "A desk", id: "desk", description: "Ola collaborative work", current: "" },
        { ...extra, name: "Ollama", id: "ollama" },
        { ...pkg, name: "Ollama", id: "ollama", current: "" },
        { ...extra, name: "Ollama", id: "homebrew/cask/ollama", current: "1" },
        { ...pkg, name: "Solar", id: "solar" },
        { ...pkg, name: "Ola tools", id: "ola-tools" },
        { ...pkg, name: "Ola", id: "ola" },
    ];
    const items = packages
        .filter((p) => !p.cask)
        .map((p) => Object.assign({}, p, { detail: p.description }));
    function Results() {
        const { filtered } = useBrewFilter({
            packages,
            installed: [],
            updates: [],
            favorites: [],
            browsing: true,
            tab: 2,
            query: "  oLa ",
            sort: 1,
            exclusions: new Set(),
        });
        const { rows: globalRows } = useGlobalRows(
            "cargo",
            "installed",
            { items, notice: "" },
            undefined,
            "Ola",
        );
        return createElement(
            "div",
            null,
            JSON.stringify([filtered.map((p) => p.id), globalRows.map((p) => p.id)]),
        );
    }
    try {
        root.render(createElement(Results));
        await waitFor(() => box.textContent);
        const [brew, cargo] = JSON.parse(box.textContent);
        expect(brew).toEqual([
            "ola",
            "ola-tools",
            "homebrew/cask/ollama",
            "ollama",
            "solar",
            "desk",
        ]);
        expect(cargo).toEqual(["ola", "ola-tools", "ollama", "solar", "desk"]);
    } finally {
        root.unmount();
    }
});

appTest(
    "walkthrough completed jobs stay in the bottom bar and never spill into the inspector",
    async () => {
        await click("Mac App Store");
        await waitFor(() => document.querySelector("aside [data-op=upgrade]")?.disabled === false);
        document.querySelector("aside [data-op=upgrade]").click();
        await click("Confirm");
        await waitFor(() => document.querySelector("aside .package-heading"));
        expect(document.querySelector("aside .result")).toBeNull();
        await click("Last operation");
        await waitFor(() => document.querySelector(".command-output"));
        expect(document.querySelector(".command-output").textContent).toContain("Mac App Store");
    },
);

appTest(
    "walkthrough dependency back restores the original package and tag",
    async () => {
        const selector = '[role="combobox"][aria-label="Tags"]';
        await waitFor(() => document.querySelector(selector));
        document
            .querySelector(selector)
            .dispatchEvent(new win.KeyboardEvent("keydown", { key: "#", bubbles: true }));
        await waitFor(() => document.querySelector(selector)?.textContent.includes("#Work"));
        const link = 'aside .relation [data-id="false:libdemo"]';
        await waitFor(() => document.querySelector(link));
        document.querySelector(link).click();
        await waitFor(() =>
            document.querySelector('tr[data-id="false:libdemo"][data-state="selected"]'),
        );
        document.querySelector('.page-header [aria-label="Back"]').click();
        await waitFor(() => document.querySelector(selector)?.textContent.includes("#Work"));
        expect(document.querySelector('tr[data-state="selected"]').dataset.id).toBe("false:alpha");
    },
    { tagged: true },
);

test("walkthrough pin badges explain who controls an installation and distinguish rustup roles", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { PinBadge } = await import("../src/components/ui/package-tools");
    const render = (manager, item) =>
        renderToStaticMarkup(createElement(PinBadge, { manager, item, lang: 0 }));
    expect(render("uv", { pinned: true, origin: "==2.3" })).toContain("uv tool ·");
    expect(render("uv", { pinned: true, origin: "==2.3" })).toContain("==2.3");
    expect(render("uv", { pinned: true, held: true })).toContain("OctoDeck ·");
    expect(render("rustup", { protected: true, detail: "stable (active, default)" })).toContain(
        "Active",
    );
    expect(render("rustup", { protected: true, detail: "stable (active, default)" })).toContain(
        "Default",
    );
});

test("mise badges and update actions distinguish latest, version branches and exact pins", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { PinBadge } = await import("../src/components/ui/package-tools");
    const { PackageControls } = await import("../src/components/global-controls");
    const badge = (item) =>
        renderToStaticMarkup(createElement(PinBadge, { manager: "mise", item, lang: 1 }));
    const controls = (entry) =>
        renderToStaticMarkup(
            createElement(PackageControls, {
                manager: "mise",
                entry,
                lang: 1,
                installed: true,
                checked: true,
                checkUpdates: () => {},
            }),
        );
    const node = {
        current: "22.1.0",
        managed: true,
        mise_request: "22",
        latest: "",
        upgradable: false,
    };
    expect(badge(node)).toContain("Ветка 22.x");
    expect(badge({ ...node, mise_request: "22.1" })).toContain("Ветка 22.1.x");
    expect(badge({ ...node, mise_request: "latest" })).toContain("latest");
    expect(badge({ current: "22.1.0" })).toBe("");
    expect(controls(node)).toContain("Проверить снова");
    expect(controls({ ...node, latest: "22.2.0", upgradable: true })).toContain(
        "Установить новую версию",
    );
    const exact = { ...node, pinned: true, mise_request: "22.1.0" };
    expect(badge(exact)).toContain("Закреплено");
    expect(badge(exact)).toContain("22.1.0");
    expect(controls(exact)).not.toContain('data-op="upgrade"');
    expect(controls(exact)).not.toContain("Проверить снова");
    expect(controls(exact)).not.toContain('data-op="unpin"');
});

appTest(
    "Cask comparison is reversible and cannot hide a different application release",
    async () => {
        const label = "Compare only up to the first comma";
        expect(button(label)).toBeUndefined();
        await click("Updates");
        const selector = 'tr[data-id="true:beta"]';
        await waitFor(() => document.querySelector(selector));
        document.querySelector(selector).click();
        await waitFor(() => document.querySelector(".inspector .manual-update"));
        expect(button(label)?.getAttribute("aria-checked")).toBe("false");
        await click(label);
        const rules = () =>
            calls.findLast(([cmd]) => cmd === "persist")?.[1].settings.caskReleaseOnly;
        expect(rules()).toEqual(["true:beta"]);
        expect(document.querySelector(selector).textContent).toContain("Possible update");
        await click(label);
        expect(rules()).toEqual([]);
        expect(calls.some(([cmd]) => cmd === "manage")).toBe(false);
    },
    { possible: true },
);
