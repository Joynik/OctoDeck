const name = (full: string) => full.split("/").at(-1) ?? full;

export function otherName(id: string, target: string) {
    return !!target && name(id) !== name(target);
}
export function sourceOptions(id: string, candidates: string[], query: string, selected: string) {
    const needle = query.trim().toLowerCase();
    const base = name(id);
    const exact: string[] = [];
    const matches: string[] = [];
    for (const full of candidates) {
        const token = name(full);
        if (token === base) {
            exact.push(full);
            continue;
        }
        if (full === selected) {
            exact.push(full);
        }
        if (needle ? full.includes(needle) : token.startsWith(base + "-")) {
            matches.push(full);
        }
    }
    const rank = (v: string) => (name(v) === needle ? 0 : name(v).startsWith(needle) ? 1 : 2);
    matches.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    return { exact, matches: matches.slice(0, 10) };
}
