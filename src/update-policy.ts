import { key, type Package } from "./brew-package";
type Rule = [string, string, number];
export function parseRule(value: string): Rule | undefined {
    try {
        const row: unknown = JSON.parse(value);
        if (
            Array.isArray(row) &&
            row.length === 3 &&
            typeof row[0] === "string" &&
            typeof row[1] === "string" &&
            Number.isSafeInteger(row[2])
        ) {
            return [row[0], row[1], row[2]];
        }
    } catch {
        return undefined;
    }
    return undefined;
}
export function updateExclusions(
    packages: Package[],
    always: string[],
    rules: string[],
    now: number,
) {
    const excluded = new Set(always);
    if (!rules.length) {
        return excluded;
    }
    const versions = new Map(packages.map((p) => [key(p), p.latest]));
    for (const value of rules) {
        const row = parseRule(value);
        if (!row) {
            continue;
        }
        const [id, version, until] = row;
        if (until > now || (version && version === versions.get(id))) {
            excluded.add(id);
        }
    }
    return excluded;
}
export function canUpgrade(p: Package, excluded: Set<string>) {
    return !!p.current && p.outdated && !p.pinned && !excluded.has(key(p));
}

const parts = (s: string) => /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:[+_-].*)?$/u.exec(s);
export function releaseKind(current: string, latest: string) {
    const a = parts(current),
        b = parts(latest);
    if (!a || !b) {
        return "other";
    }
    if (a[1] !== b[1]) {
        return "majorChange";
    }
    if (a[2] !== b[2]) {
        return "minorChange";
    }
    return a[3] !== b[3] ? "patchChange" : "other";
}
