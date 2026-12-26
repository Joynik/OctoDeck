import { Check, Plus, Tag, Tags, Trash2, X } from "lucide-react";
import { Popover } from "radix-ui";
import * as React from "react";

import { annotate, editTag } from "@/annotations";
import { labels } from "@/i18n";

import { current, update, useAnnotations } from "./tag-filter";
import { Button } from "./ui/button";
import { ReviewDialog } from "./ui/dialog";
import { Input } from "./ui/input";

type Props = { lang: number; id?: string };
function TagForm({ lang, id, name = "", close }: Props & { name?: string; close?: () => void }) {
    const [draft, set] = React.useState(name);

    const edit = React.useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        set(e.currentTarget.value);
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
            close?.();
            if (!name) {
                set("");
            }
        },
        [draft, id, name, close],
    );
    return (
        <form className={id ? "flex items-center gap-2" : "setting"} onSubmit={submit}>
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
            {close && (
                <Button
                    type="button"
                    title={labels.cancel[lang]}
                    variant="ghost"
                    size="icon"
                    onClick={close}
                >
                    <X />
                </Button>
            )}
        </form>
    );
}
export function TagSettings({ lang }: { lang: number }) {
    const { tags, entries } = useAnnotations();
    const [editing, set] = React.useState("");
    const choose = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => set(e.currentTarget.value),
        [],
    );
    const close = React.useCallback(() => set(""), []);
    const counts = React.useMemo(() => {
        const map = new Map<string, number>();
        for (const entry of Object.values(entries)) {
            for (const tag of entry.tags) {
                map.set(tag, (map.get(tag) ?? 0) + 1);
            }
        }
        return map;
    }, [entries]);
    const [pending, ask] = React.useState<HTMLButtonElement>();
    const cancel = React.useCallback(() => ask(undefined), []);
    const remove = React.useCallback(
        (name: string) => {
            update(editTag(current(), name, ""));
            if (name === editing) {
                close();
            }
            cancel();
        },
        [editing, close, cancel],
    );
    const request = React.useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            const target = event.currentTarget;
            if (counts.get(target.value)) {
                ask(target);
            } else {
                remove(target.value);
            }
        },
        [counts, remove],
    );
    const confirm = React.useCallback(() => {
        if (pending) {
            remove(pending.value);
        }
    }, [pending, remove]);
    const active = tags.includes(editing) ? editing : "";
    return (
        <>
            <h2>{labels.tags[lang]}</h2>
            <TagForm key={active} lang={lang} name={active} close={active ? close : undefined} />
            <div className="tag-cloud">
                {tags.map((name) => (
                    <div className="tag-pair" key={name}>
                        <Button
                            variant="outline"
                            value={name}
                            onClick={choose}
                            aria-pressed={active === name}
                            title={labels.editTag[lang] + " · " + name}
                        >
                            <Tag />
                            <span>{name}</span>
                            <small>{counts.get(name) ?? 0}</small>
                        </Button>
                        <Button
                            size="icon"
                            variant="ghost"
                            value={name}
                            onClick={request}
                            title={labels.deleteTag[lang] + " · " + name}
                        >
                            <Trash2 />
                        </Button>
                    </div>
                ))}
            </div>
            {pending && (
                <ReviewDialog
                    lang={lang}
                    trigger={pending}
                    cancel={cancel}
                    confirm={confirm}
                    title={labels.deleteTag[lang] + " · " + pending.value}
                    action={labels.deleteTag[lang]}
                    description={labels.keepPackages[lang]}
                >
                    <p>
                        {labels.tagUsage[lang]} · {counts.get(pending.value)}
                    </p>
                </ReviewDialog>
            )}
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
    const [open, setOpen] = React.useState(false);
    const close = React.useCallback(() => setOpen(false), []);
    return (
        <React.Fragment key={id}>
            <details className="package-notes">
                <summary>{labels.notes[lang]}</summary>
                <Input
                    aria-label={labels.notes[lang]}
                    placeholder={labels.notes[lang]}
                    maxLength={1000}
                    defaultValue={entry?.note}
                    onChange={editNote}
                    onBlur={note}
                />
            </details>
            <div className="package-notes">
                <div className="batch">
                    <Tags size={14} />
                    {labels.tags[lang]}
                    <Popover.Root open={open} onOpenChange={setOpen}>
                        <Popover.Trigger asChild>
                            <Button size="icon" variant="outline" title={labels.newTag[lang]}>
                                <Plus />
                            </Button>
                        </Popover.Trigger>
                        <Popover.Portal>
                            <Popover.Content className="popup" collisionPadding={12} sideOffset={6}>
                                <TagForm id={id} lang={lang} close={close} />
                            </Popover.Content>
                        </Popover.Portal>
                    </Popover.Root>
                </div>{" "}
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
            </div>
        </React.Fragment>
    );
}
