type Annotation = { note: string; tags: string[] };
type Annotations = { tags: string[]; entries: Record<string, Annotation> };
export const emptyAnnotations: Annotations = { tags: [], entries: {} };
function strings(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((s) => typeof s === "string");
}
export function validAnnotations(value: unknown): value is Annotations {
    if (
        !value ||
        typeof value !== "object" ||
        !("tags" in value) ||
        !strings(value.tags) ||
        !("entries" in value) ||
        !value.entries ||
        typeof value.entries !== "object" ||
        Array.isArray(value.entries)
    ) {
        return false;
    }
    const tags = new Set(value.tags);
    return Object.values(value.entries).every(
        (entry: Annotation) =>
            entry &&
            typeof entry.note === "string" &&
            strings(entry.tags) &&
            entry.tags.every((k) => tags.has(k)),
    );
}
function canonical(tags: string[], raw: string) {
    const name = raw.trim().normalize();
    return tags.find((k) => k.toLowerCase() === name.toLowerCase()) ?? name;
}
export function annotate(data: Annotations, id: string, note: string, values: string[]) {
    const tags = [...data.tags],
        assigned = new Set<string>();
    for (const value of values) {
        const name = canonical(tags, value);
        if (name) {
            assigned.add(name);
            if (!tags.includes(name)) {
                tags.push(name);
            }
        }
    }
    const entries = { ...data.entries };
    if (note || assigned.size) {
        entries[id] = { note, tags: [...assigned] };
    } else {
        delete entries[id];
    }
    return { entries, tags };
}
export function editTag(data: Annotations, old: string, raw: string): Annotations {
    const next = canonical(
        data.tags.filter((k) => k !== old),
        raw,
    );
    const replace = (tags: string[]) => [
        ...new Set(tags.map((k) => (k === old ? next : k)).filter(Boolean)),
    ];
    const tags = replace(old ? data.tags : [...data.tags, ""]);
    const entries: Annotations["entries"] = {};
    for (const [id, entry] of Object.entries(data.entries)) {
        const assigned = replace(entry.tags);
        if (entry.note || assigned.length) {
            entries[id] = { note: entry.note, tags: assigned };
        }
    }
    return { tags, entries };
}
