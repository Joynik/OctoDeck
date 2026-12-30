import { invoke } from "@tauri-apps/api/core";

import { emptyAnnotations, validAnnotations } from "./annotations";
import { isPackage } from "./brew-data";
import type { Package } from "./brew-package";
import { type PackageSet, parseSet } from "./package-set";

const defaults = {
    remoteHosts: [] as string[],
    packageSets: [] as PackageSet[],
    autoSnapshot: 0,
    appCheck: 0,
    catalogCheck: 0,
    packageCheck: 0,
    caskReinstall: 0,
    caskReleaseOnly: [] as string[],
    annotations: emptyAnnotations,
    githubCli: 0,
    historyLimit: 100,
    historyDays: 0,
    language: 0,
    serviceRefresh: 0,
    theme: 0,
    accent: 6,
    view: 0,
    installMode: 1,
    collapse: 0,
    hideRight: 0,
    hiddenSections: [] as string[],
    managerOrder: [] as string[],
    enabledManagers: ["brew", "mas"],
    managerIcons: 0,
    managerLabels: 0,
    density: 0,
    font: 0,
    fontSize: 0,
    motion: 0,
    widths: [210, 363],
    favorites: [] as string[],
    deferredUpdates: [] as string[],
    excluded: [] as string[],
    following: [] as string[],
    localHolds: [] as string[],
    uvxPins: [] as string[],
    globalFavorites: [] as string[],
    preferredSources: [] as string[],
};
type Settings = typeof defaults;
export type OptionName = Exclude<
    keyof Settings,
    | "remoteHosts"
    | "packageSets"
    | "annotations"
    | "hiddenSections"
    | "managerOrder"
    | "enabledManagers"
    | "widths"
    | "favorites"
    | "deferredUpdates"
    | "caskReleaseOnly"
    | "excluded"
    | "following"
    | "preferredSources"
    | "globalFavorites"
    | "localHolds"
    | "uvxPins"
>;
const names = Object.keys(defaults).filter((name): name is keyof Settings =>
    Object.hasOwn(defaults, name),
);
let settings = defaults;
let writable = false;
let editRevision = 0;
let writes = Promise.resolve();
let failedWrite: string | undefined;
export async function persisted() {
    if (!writable) {
        throw new Error("settings.json");
    }
    const pending = writes;
    await pending;
    if (pending !== writes) {
        await persisted();
    }
    if (failedWrite) {
        throw new Error(failedWrite);
    }
}
export function decodeSettings(raw: unknown): Settings {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error("Invalid settings.json");
    }
    const result = { ...defaults, ...raw };
    for (const name of names) {
        const value = result[name];
        if (name === "packageSets") {
            if (!Array.isArray(value)) {
                throw new Error(name);
            }
            result.packageSets = value.map(parseSet);
        } else if (name === "annotations") {
            if (!validAnnotations(value)) {
                throw new Error(name);
            }
        } else if (name === "widths") {
            if (
                !Array.isArray(value) ||
                value.length !== 2 ||
                !value.every((n) => typeof n === "number" && Number.isFinite(n) && n > 0)
            ) {
                throw new Error(name);
            }
        } else if (Array.isArray(defaults[name])) {
            if (!Array.isArray(value) || !value.every((s) => typeof s === "string")) {
                throw new Error(name);
            }
        } else if (!Number.isInteger(value)) {
            throw new Error(name);
        }
    }
    return result;
}
function legacy() {
    const data: Record<string, unknown> = {};
    for (const name of names) {
        const value = localStorage.getItem(name);
        if (value !== null) {
            data[name] = JSON.parse(value);
        }
    }
    return decodeSettings(data);
}
let report: (reason: string) => void = () => {};
export async function initialize(onError: (reason: string) => void) {
    report = onError;
    let imported: Settings | undefined;
    try {
        imported = legacy();
    } catch {
        imported = undefined;
    }
    writable = false;
    let recovery: Error | undefined;
    try {
        settings = decodeSettings(
            await invoke<unknown>("preferences", { initial: imported ?? null }),
        );
    } catch (error) {
        try {
            settings = decodeSettings(await invoke<unknown>("previous_settings"));
        } catch {
            throw error;
        }
        recovery = new Error("settings.previous.json", { cause: error });
    }
    const { githubCli, historyLimit, historyDays } = settings;
    await invoke("configure_preferences", { settings: { githubCli, historyLimit, historyDays } });
    if (recovery) {
        throw recovery;
    }
    writable = true;
    if (imported) {
        try {
            for (const name of names) {
                localStorage.removeItem(name);
            }
            localStorage.removeItem("inventory");
        } catch {
            console.warn("Legacy storage unavailable");
        }
    }
}
export function saved<K extends keyof Settings>(name: K) {
    return settings[name];
}
export function save<K extends keyof Settings>(name: K, data: Settings[K]) {
    saveSettings({ [name]: data });
}
// A restore can fail independently of ordinary preference edits.
export async function restoreSettings(patch: Partial<Settings>) {
    await persisted();
    const before = settings;
    const next = decodeSettings({ ...before, ...patch });
    const write = writes
        .then(() => invoke<void>("persist", { settings: next }))
        .then(() => {
            // Preserve edits queued while the native write was in flight.
            const edits = Object.fromEntries(
                names.filter((k) => settings[k] !== before[k]).map((k) => [k, settings[k]]),
            );
            settings = { ...next, ...edits };
            return undefined;
        });
    writes = write.catch(() => {});
    await write;
}
export function saveSettings(patch: Partial<Settings>) {
    settings = { ...settings, ...patch };
    if (!writable) {
        return;
    }
    const revision = ++editRevision;
    writes = writes
        .then(() => (revision === editRevision ? invoke<void>("persist", { settings }) : undefined))
        .then(() => {
            failedWrite = undefined;
            return report("");
        })
        .catch((e: unknown) => {
            failedWrite = String(e);
            report(failedWrite);
        });
}

type Inventory = { time: number; rows: Package[] };
export async function inventory(): Promise<Inventory> {
    const value = await invoke<Inventory | null>("snapshot").catch(() => null);
    if (
        value &&
        Number.isFinite(value.time) &&
        Array.isArray(value.rows) &&
        value.rows.every(isPackage)
    ) {
        return value;
    }
    return { time: 0, rows: [] };
}

// Local uvx IDs include the environment directory, including external volumes.
const portableKey = (key: string) => !/^uvx:[^:]+:\//u.test(key);
export function portable(input: unknown = settings) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new Error("backupError");
    }
    const fields = Object.fromEntries(
        names
            .filter((k) => k !== "remoteHosts" && k !== "githubCli" && Object.hasOwn(input, k))
            .map((k) => [k, Reflect.get(input, k)]),
    );
    const decoded = decodeSettings(fields);
    if (Object.hasOwn(fields, "globalFavorites")) {
        fields.globalFavorites = decoded.globalFavorites.filter(portableKey);
    }
    if (Object.hasOwn(fields, "uvxPins")) {
        fields.uvxPins = decoded.uvxPins.filter((value) => !value.includes(":/"));
    }
    if (Object.hasOwn(fields, "annotations")) {
        fields.annotations = {
            ...decoded.annotations,
            entries: Object.fromEntries(
                Object.entries(decoded.annotations.entries).filter(([key]) => portableKey(key)),
            ),
        };
    }
    if (Object.hasOwn(fields, "packageSets")) {
        fields.packageSets = decoded.packageSets;
    }
    if (
        /(?:gh[pousr]_|github_pat_|sk-[a-z0-9_-]{16}|BEGIN [^"]*PRIVATE KEY|(?:bearer\s+|(?:password|passwd|token|secret|api[_-]?key)\s*[:=])|https?:\/\/[^/" ]+@|\/Users\/)/iu.test(
            JSON.stringify(fields),
        )
    ) {
        throw new Error("backupSecret");
    }
    return fields;
}
