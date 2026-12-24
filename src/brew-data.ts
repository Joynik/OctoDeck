import type { Package, Tap } from "./brew-package";

function record(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}
function tap(v: unknown): v is Tap {
    return (
        record(v) &&
        typeof v.name === "string" &&
        (v.trusted === undefined || v.trusted === null || typeof v.trusted === "boolean") &&
        typeof v.official === "boolean" &&
        Number.isInteger(v.formulae) &&
        Number.isInteger(v.casks) &&
        [v.formulaNames, v.caskNames].every(
            (names) =>
                names === undefined ||
                names === null ||
                (Array.isArray(names) && names.every((n) => typeof n === "string")),
        )
    );
}
export function isPackage(v: unknown): v is Package {
    return (
        record(v) &&
        [v.id, v.name, v.description, v.tap, v.current, v.latest].every(
            (x) => typeof x === "string",
        ) &&
        [v.cask, v.pinned, v.outdated, v.dependency].every((x) => typeof x === "boolean") &&
        [v.path, v.host, v.repository, v.location, v.homepage].every(
            (x) => x === undefined || x === null || typeof x === "string",
        ) &&
        (v.requested === null || v.requested === undefined || typeof v.requested === "boolean") &&
        (v.lifecycle === null ||
            v.lifecycle === undefined ||
            ["disabled", "deprecated", "unlisted"].includes(String(v.lifecycle))) &&
        (v.reason === null || v.reason === undefined || typeof v.reason === "string") &&
        (v.app_version === undefined ||
            (record(v.app_version) &&
                typeof v.app_version.version === "string" &&
                typeof v.app_version.build === "string")) &&
        (v.possible_update === undefined || typeof v.possible_update === "boolean") &&
        (v.linked === undefined || typeof v.linked === "boolean") &&
        Array.isArray(v.dependencies) &&
        v.dependencies.every(
            (pair: unknown) =>
                Array.isArray(pair) &&
                pair.length === 2 &&
                typeof pair[0] === "string" &&
                typeof pair[1] === "boolean",
        )
    );
}
export function parseTrust(text: string) {
    const value: unknown = JSON.parse(text);
    if (
        !record(value) ||
        !tap(value.tap) ||
        typeof value.message !== "string" ||
        !Array.isArray(value.added) ||
        !value.added.every(isPackage)
    ) {
        throw new Error("Invalid Homebrew trust response");
    }
    return { tap: value.tap, message: value.message, added: value.added };
}
export function parseTaps(text: string) {
    const data: unknown = JSON.parse(text);
    if (!Array.isArray(data) || !data.every(tap)) {
        throw new Error("Invalid Homebrew taps");
    }
    return data;
}
export function parseServices(text: string) {
    const data: unknown = JSON.parse(text);
    if (!Array.isArray(data)) {
        throw new Error("Invalid Homebrew services");
    }
    return data.map((row: unknown) => {
        if (!record(row) || typeof row.name !== "string" || typeof row.status !== "string") {
            throw new Error("Invalid Homebrew service");
        }
        return {
            name: row.name,
            status: row.status,
            user: typeof row.user === "string" ? row.user : undefined,
            file: typeof row.file === "string" ? row.file : undefined,
            log_path: typeof row.log_path === "string" ? row.log_path : undefined,
            error_log_path: typeof row.error_log_path === "string" ? row.error_log_path : undefined,
            exit_code: typeof row.exit_code === "number" ? row.exit_code : undefined,
        };
    });
}
