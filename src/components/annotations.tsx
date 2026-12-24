import { Check, Plus, Tags, Trash2 } from "lucide-react";
import * as React from "react";

import { annotate, editTag } from "@/annotations";
import { labels } from "@/i18n";
import { save, saved } from "@/preferences";

import { Button } from "./ui/button";
import { Input } from "./ui/input";

const Choice = React.lazy(() => import("./choice"));
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
const current = () => saved("annotations");
function update(data: ReturnType<typeof current>) {
    save("annotations", data);
    for (const listener of listeners) {
        listener();
    }
}
function useAnnotations() {
    return React.useSyncExternalStore(subscribe, current);
}
export function useTagFilter() {
    const { tags, entries } = useAnnotations();
    const [selected, select] = React.useState("");
    const index = tags.indexOf(selected) + 1;
    const change = React.useCallback((n: number) => select(tags[n - 1] ?? ""), [tags]);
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
type Props = { lang: number; id?: string };
function TagForm({ lang, id, name = "" }: Props & { name?: string }) {
    const [draft, set] = React.useState(name);
    const [confirm, ask] = React.useState(false);
    const edit = React.useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        set(e.currentTarget.value);
        ask(false);
    }, []);
    const submit = React.useCallback(
        (e: React.FormEvent) => {
            e.preventDefault();
            if (!draft.trim()) {
                return;
            }
            const data = current();
            const entry = id ? data.entries[id] : undefined;
            update(
                id
                    ? annotate(data, id, entry?.note ?? "", [...(entry?.tags ?? []), draft])
                    : editTag(data, name, draft),
            );
            if (!name) {
                set("");
            }
        },
        [draft, id, name],
    );
    const remove = React.useCallback(() => {
        if (confirm) {
            update(editTag(current(), name, ""));
        } else {
            ask(true);
        }
    }, [confirm, name]);
    return (
        <form className="flex items-center gap-2" onSubmit={submit}>
            <Input
                aria-label={name || labels.newTag[lang]}
                placeholder={labels.newTag[lang]}
                maxLength={48}
                value={draft}
                onChange={edit}
            />
            <Button
                type="submit"
                size="icon"
                variant="ghost"
                disabled={!draft.trim() || draft === name}
                title={name ? labels.saveTag[lang] : labels.newTag[lang]}
            >
                {name ? <Check /> : <Plus />}
            </Button>
            {name && (
                <Button
                    type="button"
                    size={confirm ? "sm" : "icon"}
                    variant="ghost"
                    title={labels.deleteTag[lang]}
                    onClick={remove}
                >
                    {confirm ? labels.deleteTag[lang] : <Trash2 />}
                </Button>
            )}
        </form>
    );
}
export function TagSettings({ lang }: { lang: number }) {
    const { tags } = useAnnotations();
    return (
        <>
            <h2>{labels.tags[lang]}</h2>
            <TagForm lang={lang} />
            {tags.map((name) => (
                <TagForm key={name} lang={lang} name={name} />
            ))}
        </>
    );
}
export function AnnotationEditor({ lang, id }: Required<Props>) {
    const { entries, tags } = useAnnotations();
    const entry = entries[id];
    const toggle = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const name = e.currentTarget.value;
            const data = current(),
                item = data.entries[id],
                assigned = item?.tags ?? [];
            update(
                annotate(
                    data,
                    id,
                    item?.note ?? "",
                    assigned.includes(name)
                        ? assigned.filter((k) => k !== name)
                        : [...assigned, name],
                ),
            );
        },
        [id],
    );
    const draft = React.useRef<string | undefined>(undefined);
    const editNote = React.useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        draft.current = e.currentTarget.value;
    }, []);
    const note = React.useCallback(() => {
        if (draft.current === undefined) {
            return;
        }
        const value = draft.current.trim();
        draft.current = undefined;
        const data = current(),
            item = data.entries[id];
        if (value !== (item?.note ?? "")) {
            update(annotate(data, id, value, item?.tags ?? []));
        }
    }, [id]);
    React.useEffect(() => note, [note]);
    return (
        <details key={id} className="package-notes">
            <summary>
                <Tags size={14} /> {labels.tags[lang]} · {labels.notes[lang]}{" "}
                {entry?.tags.join(", ")}
            </summary>
            <Input
                aria-label={labels.notes[lang]}
                placeholder={labels.notes[lang]}
                maxLength={1000}
                defaultValue={entry?.note}
                onChange={editNote}
                onBlur={note}
            />
            <div className="flex flex-wrap gap-1">
                {tags.map((name) => (
                    <Button
                        key={name}
                        size="sm"
                        variant={entry?.tags.includes(name) ? "secondary" : "outline"}
                        aria-pressed={!!entry?.tags.includes(name)}
                        value={name}
                        onClick={toggle}
                    >
                        {name}
                    </Button>
                ))}
            </div>
            <TagForm id={id} lang={lang} />
        </details>
    );
}
