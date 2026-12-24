import type { Package } from "./brew-package";

const numeric = new Intl.Collator("en", { numeric: true });
const suffix = /@([0-9]+(?:\.[0-9]+)*|latest|nightly|rc|beta|canary|preview|alpha|dev)$/iu;
function rank(name: string) {
    const tag = suffix.exec(name)?.[1];
    if (!tag) {
        return 3;
    }
    if (tag === "latest") {
        return 2;
    }
    return /^\d/u.test(tag) ? 1 : 0;
}

export function tapPackages(names: string[], members: Package[], only: boolean) {
    const byName = new Map(members.map((p) => [p.id.split("/").at(-1) ?? p.id, p]));
    const ids = new Set(names.map((id) => id.split("/").at(-1) ?? id));
    for (const [name, item] of byName) {
        if (item.current) {
            ids.add(name);
        }
    }
    const groups = new Map<string, string[]>();
    for (const id of ids) {
        const base = id.replace(suffix, "");
        const key = rank(id) === 0 && !ids.has(base) ? id : base;
        const variants = groups.get(key) ?? [];
        variants.push(id);
        groups.set(key, variants);
    }
    return [...groups.values()].flatMap((variants) => {
        const installed = variants.filter((id) => byName.get(id)?.current);
        const visible = only ? installed : variants;
        if (!visible.length) {
            return [];
        }
        const [name] = visible.toSorted((a, b) => rank(b) - rank(a) || numeric.compare(b, a));
        return [{ name, item: byName.get(name), installed, variants: variants.length }];
    });
}

// A full URL must map to the same GitHub repository Homebrew resolves for owner/name.
export function tapName(input: string) {
    const value = input.trim();
    const url = /^https:\/\/github\.com\/([\w.-]+)\/homebrew-([\w.-]+?)\/?$/iu.exec(value);
    const name = url ? url[1] + "/" + url[2].replace(/\.git$/iu, "") : value;
    return /^[\w][\w.-]*\/[\w][\w.-]*$/u.test(name) ? name : "";
}
