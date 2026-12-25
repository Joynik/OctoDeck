import * as React from "react";

import { labels } from "@/i18n";
import { save, saved } from "@/preferences";

const Choice = React.lazy(() => import("./choice"));
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
export const current = () => saved("annotations");
export function update(data: ReturnType<typeof current>) {
    save("annotations", data);
    for (const listener of listeners) {
        listener();
    }
}
export function useAnnotations() {
    return React.useSyncExternalStore(subscribe, current);
}
export function useTagFilter(scope = "default") {
    const { tags, entries } = useAnnotations();
    const [selection, select] = React.useState<Record<string, string>>({});
    const selected = selection[scope] ?? "";
    const index = tags.indexOf(selected) + 1;
    const change = React.useCallback(
        (n: number, target = scope) => select((prev) => ({ ...prev, [target]: tags[n - 1] ?? "" })),
        [tags, scope],
    );
    const ids = React.useMemo(
        () =>
            index
                ? new Set(Object.keys(entries).filter((id) => entries[id].tags.includes(selected)))
                : null,
        [entries, index, selected],
    );
    return { tags, index, change, ids };
}
export function TagFilter({
    filter,
    lang,
}: {
    filter: ReturnType<typeof useTagFilter>;
    lang: number;
}) {
    const options = React.useMemo(
        () => [labels.allTags[lang], ...filter.tags.map((k) => "#" + k)],
        [filter.tags, lang],
    );
    return filter.tags.length ? (
        <Choice
            label={labels.tags[lang]}
            options={options}
            value={filter.index}
            change={filter.change}
        />
    ) : null;
}
