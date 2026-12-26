import type { Package } from "./brew-package";
type BrewIdentity = Pick<Package, "tap" | "id" | "cask" | "current">;

type Searchable = {
    name?: string;
    id?: string;
    detail?: string;
    description?: string;
    summary?: string;
    bundle?: string;
    path?: string | null;
};

// Preserve the selected sorting mode within each group, including chart positions.
function rank(item: Searchable, term: string) {
    const name = item.name?.toLowerCase() ?? "";
    const id = item.id?.toLowerCase() ?? "";
    const token = id.slice(id.lastIndexOf("/") + 1);
    if (name === term || id === term || token === term) {
        return 0;
    }
    if (name.startsWith(term) || id.startsWith(term) || token.startsWith(term)) {
        return 1;
    }
    // A short prefix may omit a doubled letter, as in "ola" for "Ollama".
    if (
        term.length >= 3 &&
        (singleLetters(name).startsWith(term) || singleLetters(token).startsWith(term))
    ) {
        return 2;
    }
    if (name.includes(term) || id.includes(term)) {
        return 3;
    }
    if (
        item.description?.toLowerCase().includes(term) ||
        item.detail?.toLowerCase().includes(term) ||
        item.summary?.toLowerCase().includes(term) ||
        item.bundle?.toLowerCase().includes(term) ||
        (item.bundle !== undefined && item.path?.toLowerCase().includes(term))
    ) {
        return 4;
    }
    return 5;
}

function singleLetters(value: string) {
    return value.replace(/([a-z])\1+/gu, "$1");
}

export function packageMatches(item: Searchable, term: string) {
    return rank(item, term) < 5;
}

export function rankedPackages<T extends Searchable>(
    items: T[],
    term: string,
    keepProviderResults = false,
    sort?: (a: T, b: T) => number,
) {
    if (!term) {
        return sort ? items.toSorted(sort) : items;
    }
    const groups: T[][] = [[], [], [], [], [], []];
    for (const item of items) {
        const index = rank(item, term);
        if (index < 5 || keepProviderResults) {
            groups[index].push(item);
        }
    }
    if (sort) {
        for (const group of groups) {
            group.sort(sort);
        }
    }
    return groups.flat();
}

// A fully qualified Homebrew token and its short form can describe one installation.
// Keep different taps, kinds and installed entries independent.
const identity = (p: BrewIdentity) =>
    (p.cask ? "c:" : "f:") + (p.id.includes("/") ? p.id : p.tap + "/" + p.id);

export function preferInstalled<T extends BrewIdentity>(items: T[]) {
    const installed = new Set<string>();
    for (const p of items) {
        if (p.current) {
            installed.add(identity(p));
        }
    }
    if (!installed.size) {
        return items;
    }
    return items.filter((p) => p.current || !installed.has(identity(p)));
}
