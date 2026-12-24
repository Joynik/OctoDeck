import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, Download, Plus, Trash2, Upload } from "lucide-react";
import * as React from "react";

import type { Package } from "@/brew-package";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";
import {
    compare,
    makeSet,
    type PackageSet,
    parseSet,
    registrySource,
    type Target,
    targetKey,
} from "@/package-set";
import { save, saved } from "@/preferences";
import {
    type Capture,
    capture,
    jobs,
    type Preview,
    preview,
    type Refresh,
    saveSet,
} from "@/restore";

import Choice from "./choice";
import { type Manager, managers } from "./managers";
import type { Submit } from "./operation-queue";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { PageHeader } from "./ui/page-header";

const presets = makeSet(
    "Graphics & Design",
    "collection",
    ["inkscape", "gimp", "krita"].map((id) => ({
        manager: "brew",
        source: "homebrew/cask",
        version: "",
        cask: true,
        id,
    })),
);
const sources = ["Formula", "Cask", ...Object.keys(managers).filter((k) => k !== "brew")];
type Props = {
    lang: number;
    ids: Manager[];
    installed: Package[] | null;
    python?: string;
    submit: Submit;
    refresh: Refresh;
    back: () => void;
    busy: boolean;
};
function AddTarget({ lang, add }: { lang: number; add: (p: Target) => void }) {
    const [index, choose] = React.useState(0),
        [value, set] = React.useState("");
    const edit = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => set(e.currentTarget.value),
        [],
    );
    const append = React.useCallback(
        (e: React.FormEvent) => {
            e.preventDefault();
            const manager = index < 2 ? "brew" : (sources[index] as Manager);
            const id = value.trim();
            const source =
                index < 2
                    ? id.split("/").length === 3
                        ? id.split("/").slice(0, 2).join("/")
                        : index
                          ? "homebrew/cask"
                          : "homebrew/core"
                    : registrySource(manager);
            add({ manager, source, id, version: "", cask: index === 1 });
            set("");
        },
        [add, index, value],
    );
    return (
        <form className="bar" onSubmit={append}>
            <Choice
                options={sources}
                value={index}
                change={choose}
                label={labels.managerSections[lang]}
            />
            <Input
                value={value}
                maxLength={512}
                onChange={edit}
                placeholder={labels.name[lang]}
                aria-label={labels.name[lang]}
            />
            <Button
                type="submit"
                variant="outline"
                size="icon"
                title={labels.addItem[lang]}
                disabled={!value.trim()}
            >
                <Plus />
            </Button>
        </form>
    );
}
export default function PackageLibrary({
    lang,
    ids,
    installed,
    python,
    submit,
    refresh,
    back,
    busy,
}: Props) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const request = React.useMemo(
        () => ({ ids, installed, python, busy }),
        [ids, installed, python, busy],
    );
    const [response, set] = React.useState<{ request: typeof request; data: Capture }>();
    const state = response?.request === request ? response.data : undefined;
    const [error, fail] = React.useState("");
    const [sets, update] = React.useState(() => saved("packageSets"));
    const [active, select] = React.useState(presets.name);
    const [name, rename] = React.useState("");
    const [selected, pick] = React.useState<string[]>([]);
    const [prepared, show] = React.useState<{
        state: Capture;
        collection: PackageSet;
        plans: Preview[];
    }>();

    const [loading, wait] = React.useState(false);
    const [confirm, ask] = React.useState(false);
    const [path, report] = React.useState("");
    const input = React.useRef<HTMLInputElement>(null);
    const browse = React.useCallback(() => input.current?.click(), []);
    const current = sets.find((s) => s.name === (active || presets.name)) ?? presets;
    const plans =
        prepared && prepared.state === state && prepared.collection === current
            ? prepared.plans
            : undefined;
    useIssue(t("snapshots"), error);
    React.useEffect(() => {
        if (request.busy) {
            return undefined;
        }
        const controller = new AbortController();
        void capture(request.ids, request.installed, request.python, controller.signal)
            .then((data) => {
                if (!controller.signal.aborted) {
                    update(saved("packageSets"));
                    set({ request, data });
                }
                return undefined;
            })
            .catch((e: unknown) => fail(String(e)));
        return () => controller.abort();
    }, [request]);
    const rows = React.useMemo(
        () => (state ? compare(current.items, state.items, state.available) : []),
        [current, state],
    );
    const clear = React.useCallback(() => {
        show(undefined);
        pick([]);
        ask(false);
        report("");
        fail("");
    }, []);
    const store = React.useCallback(
        (data: PackageSet, replace = false) => {
            if (!replace && saved("packageSets").some((s) => s.name === data.name)) {
                fail(labels.nameTaken[lang]);
                return;
            }
            try {
                update(saveSet(data));
                select(data.name);
                rename("");
                clear();
            } catch (e) {
                fail(String(e));
            }
        },
        [clear, lang],
    );
    const saveNew = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            if (!state) {
                return;
            }
            const snapshot = e.currentTarget.value === "snapshot";
            store(makeSet(name, snapshot ? "snapshot" : "collection", snapshot ? state.items : []));
        },
        [state, name, store],
    );
    const open = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            select(e.currentTarget.value);
            clear();
        },
        [clear],
    );
    const edit = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => rename(e.currentTarget.value),
        [],
    );
    const remove = React.useCallback(() => {
        if (!confirm) {
            ask(true);
            return;
        }
        const next = saved("packageSets").filter((s) => s.name !== current.name);
        save("packageSets", next);
        update(next);

        select("");
        clear();
    }, [current, confirm, clear]);
    const add = React.useCallback(
        (p: Target) => store({ ...current, items: [...current.items, p] }, true),
        [current, store],
    );
    const drop = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) =>
            store(
                {
                    ...current,
                    items: current.items.filter((p) => targetKey(p) !== e.currentTarget.value),
                },
                true,
            ),
        [current, store],
    );
    const toggle = React.useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
        const key = e.currentTarget.value;
        pick((prev) => (prev.includes(key) ? prev.filter((v) => v !== key) : [...prev, key]));
    }, []);
    const all = React.useCallback(
        () => pick(rows.filter((r) => r.state === "absent").map((r) => targetKey(r.item))),
        [rows],
    );
    const read = React.useCallback(
        async (e: React.ChangeEvent<HTMLInputElement>) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (!file) {
                return;
            }
            try {
                if (file.size > 8388608) {
                    throw new Error("8 MiB");
                }
                store(parseSet(JSON.parse(await file.text())));
            } catch {
                fail(labels.invalidSet[lang]);
            }
        },
        [store, lang],
    );
    const write = React.useCallback(async () => {
        try {
            report(await invoke<string>("export_data", { data: current }));
        } catch (e) {
            fail(String(e));
        }
    }, [current]);
    const chosen = React.useMemo(() => {
        const keys = new Set(selected);
        return current.items.filter((p) => keys.has(targetKey(p)));
    }, [selected, current.items]);
    const prepare = React.useCallback(async () => {
        if (!state) {
            return;
        }
        wait(true);
        const result = await preview(chosen, state);
        show({ state, collection: current, plans: result });
        wait(false);
    }, [chosen, state, current]);
    const cancel = React.useCallback(() => show(undefined), []);
    const run = React.useCallback(() => {
        if (plans?.length) {
            submit(jobs(plans, refresh));
            clear();
        }
    }, [plans, refresh, submit, clear]);
    return (
        <section className="dashboard">
            <div className="dashboard-inner">
                <PageHeader title={t("snapshots")}>
                    <Button variant="ghost" size="icon" onClick={back} title={t("back")}>
                        <ArrowLeft />
                    </Button>
                    <Button variant="outline" onClick={browse} disabled={loading}>
                        <Upload />
                        {t("chooseFile")}
                    </Button>
                    <Input
                        hidden
                        ref={input}
                        type="file"
                        accept=".json"
                        aria-label="JSON"
                        onChange={read}
                    />
                </PageHeader>
                <fieldset
                    disabled={loading || !!plans}
                    className="flex flex-wrap items-center gap-2"
                >
                    <Input
                        className="max-w-64"
                        maxLength={96}
                        placeholder={t("setName")}
                        aria-label={t("setName")}
                        value={name}
                        onChange={edit}
                    />
                    <Button
                        variant="outline"
                        value="snapshot"
                        onClick={saveNew}
                        disabled={
                            !name.trim() ||
                            !state ||
                            busy ||
                            state.available.size !== ids.length ||
                            (!installed && ids.includes("brew"))
                        }
                    >
                        {t("newSnapshot")}
                    </Button>
                    <Button
                        variant="outline"
                        value="collection"
                        onClick={saveNew}
                        disabled={!name.trim() || !state}
                    >
                        {t("newCollection")}
                    </Button>
                </fieldset>
                <p className="muted">
                    {state
                        ? ids
                              .filter((id) => !state.available.has(id))
                              .map((id) => managers[id][0] + " · " + t("unsupported"))
                              .join(", ")
                        : t("loading")}
                </p>
                <div className="library-grid">
                    <fieldset disabled={loading || !!plans}>
                        {(sets.some((s) => s.name === presets.name)
                            ? sets
                            : [...sets, presets]
                        ).map((s) => (
                            <Button
                                className="w-full justify-start"
                                key={s.name}
                                title={s.name}
                                variant={current.name === s.name ? "secondary" : "ghost"}
                                value={s.name}
                                onClick={open}
                            >
                                <span className="truncate">{s.name}</span>
                                <small>{s.items.length}</small>
                            </Button>
                        ))}
                    </fieldset>
                    <div className="min-w-0">
                        <div className="bar flex-wrap">
                            <h2>{current.name}</h2>
                            <small>{new Date(current.created).toLocaleString()}</small>
                            <Button size="icon" variant="ghost" onClick={write} title={t("export")}>
                                <Download />
                            </Button>
                            {current !== presets && (
                                <Button
                                    variant="ghost"
                                    disabled={loading || !!plans}
                                    onClick={remove}
                                    title={t("deleteSet")}
                                >
                                    <Trash2 />
                                    {confirm && t("deleteSet")}
                                </Button>
                            )}
                        </div>
                        {path && <code>{path}</code>}
                        {plans ? (
                            <>
                                <p>{t("restoreHint")}</p>
                                <pre>{plans.map((p) => p.command).join("\n")}</pre>
                                <p>
                                    {t("unsupported")} · {selected.length - plans.length}
                                </p>
                                <Button disabled={!plans.length} onClick={run}>
                                    {t("enqueue")} · {plans.length}
                                </Button>
                                <Button variant="outline" onClick={cancel}>
                                    {t("cancel")}
                                </Button>
                            </>
                        ) : (
                            <fieldset disabled={loading}>
                                {current.kind === "collection" && (
                                    <AddTarget lang={lang} add={add} />
                                )}
                                <div className="bar flex-wrap">
                                    <Button variant="ghost" onClick={all}>
                                        {t("selectMissing")}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        onClick={prepare}
                                        disabled={!selected.length || busy}
                                    >
                                        {t("preview")} · {selected.length}
                                    </Button>
                                </div>
                                {rows.map(({ item, local, state: status }) => {
                                    const key = targetKey(item);
                                    return (
                                        <div className="setting gap-2" key={key}>
                                            <Checkbox
                                                value={key}
                                                aria-label={item.id}
                                                disabled={status !== "absent"}
                                                checked={selected.includes(key)}
                                                onClick={toggle}
                                            />
                                            <span className="min-w-0 grow break-all">
                                                {item.id}
                                                <small>
                                                    {item.source} · {item.version}{" "}
                                                    {local &&
                                                        item.version !== local.version &&
                                                        " → " + local.version}
                                                </small>
                                            </span>
                                            <small>{t(status)}</small>
                                            {current.kind === "collection" && (
                                                <Button
                                                    value={key}
                                                    onClick={drop}
                                                    size="icon"
                                                    title={t("dropItem")}
                                                    variant="ghost"
                                                >
                                                    <Trash2 />
                                                </Button>
                                            )}
                                        </div>
                                    );
                                })}
                            </fieldset>
                        )}
                    </div>
                </div>
            </div>
        </section>
    );
}
