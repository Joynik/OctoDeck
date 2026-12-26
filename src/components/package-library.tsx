import { invoke } from "@tauri-apps/api/core";
import { Download, Plus, Trash2, Upload } from "lucide-react";
import * as React from "react";

import type { Package } from "@/brew-package";
import { labels } from "@/i18n";
import { useSettingsIssue } from "@/issues";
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
import { ReviewDialog } from "./ui/dialog";
import { Input } from "./ui/input";
import { PageHeader } from "./ui/page-header";
import { EmptyState, PackageLine, PackageTable, PageControls, SelectionBar } from "./ui/selection";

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
    chooseVersion?: (item: Package, source: boolean) => void;
    lang: number;
    ids: Manager[];
    installed: Package[] | null;
    python?: string;
    submit: Submit;
    refresh: Refresh;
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
        <form className="setting" onSubmit={append}>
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
    chooseVersion,
    lang,
    ids,
    installed,
    python,
    submit,
    refresh,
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
        trigger: HTMLButtonElement;
        selected: string[];
    }>();

    const [loading, wait] = React.useState(false);
    const [confirm, ask] = React.useState(false);
    const [path, report] = React.useState("");
    const input = React.useRef<HTMLInputElement>(null);
    const browse = React.useCallback(() => input.current?.click(), []);
    const current = sets.find((s) => s.name === (active || presets.name)) ?? presets;
    const plans =
        prepared &&
        prepared.state === state &&
        prepared.collection === current &&
        prepared.selected === selected
            ? prepared.plans
            : undefined;
    useSettingsIssue(t("snapshots"), error);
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
    const size = 50;
    const [cursor, move] = React.useState(0);
    const page = Math.min(cursor, Math.max(0, Math.ceil(rows.length / size) - 1));
    const visible = rows.slice(page * size, (page + 1) * size);
    const clear = React.useCallback(() => {
        show(undefined);
        move(0);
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
    const original = !saved("managerIcons");
    const missing = React.useMemo(
        () => rows.filter((r) => r.state === "absent").map((r) => r.item),
        [rows],
    );
    const unselect = React.useCallback(() => pick([]), []);
    const chosen = React.useMemo(() => {
        const idsSet = new Set(selected);
        return missing.filter((item) => idsSet.has(targetKey(item)));
    }, [missing, selected]);
    const keys = new Set(chosen.map(targetKey));
    const hidden = chosen.length - visible.filter((row) => keys.has(targetKey(row.item))).length;
    const differences = React.useMemo(() => {
        const wanted = new Set(current.items.map(targetKey));
        return current.kind === "snapshot"
            ? (state?.items.filter((p) => !wanted.has(targetKey(p))) ?? [])
            : [];
    }, [current, state]);
    const options = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const target = rows[Number(e.currentTarget.value)];
            const item = installed?.find(
                (p) => p.id === target.item.id && p.cask === target.item.cask,
            );
            if (item) {
                chooseVersion?.(item, target.state === "differentSource");
            }
        },
        [rows, installed, chooseVersion],
    );
    const prepare = React.useCallback(
        async (e: React.MouseEvent<HTMLButtonElement>) => {
            const trigger = e.currentTarget;
            if (!state) {
                return;
            }
            wait(true);
            try {
                const result = await preview(chosen, state);
                show({ state, collection: current, plans: result, trigger, selected });
            } catch (err) {
                fail(String(err));
            } finally {
                wait(false);
            }
        },
        [chosen, state, current, selected],
    );
    const cancel = React.useCallback(() => show(undefined), []);
    const run = React.useCallback(() => {
        if (plans?.length && !busy) {
            submit(jobs(plans, refresh));
            clear();
        }
    }, [plans, refresh, submit, clear, busy]);
    return (
        <div className="settings-tool">
            <div className="dashboard-inner">
                <PageHeader title={t("snapshots")}>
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
                            <small>
                                {new Date(current.created).toLocaleString(["en", "ru", "uk"][lang])}
                            </small>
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
                        {plans && (
                            <ReviewDialog
                                title={t("planCheck") + " · " + plans.length}
                                description={t("restoreHint")}
                                lang={lang}
                                trigger={prepared?.trigger}
                                cancel={cancel}
                                confirm={run}
                                disabled={busy || !plans.length}
                                action={t("enqueue") + " · " + plans.length}
                            >
                                {plans.map((p) => (
                                    <div key={targetKey(p.item)}>
                                        <strong>
                                            {p.item.id} · {p.item.source}
                                        </strong>
                                        <pre>{p.command}</pre>
                                    </div>
                                ))}
                                {chosen.length > plans.length && (
                                    <p>
                                        {t("unsupported")} · {chosen.length - plans.length}
                                    </p>
                                )}
                            </ReviewDialog>
                        )}
                        <fieldset disabled={loading}>
                            {state && current.kind === "collection" && (
                                <AddTarget lang={lang} add={add} />
                            )}
                            <div className="work-tools">
                                <span className="muted">
                                    {t("shownRows")} · {visible.length} / {rows.length}
                                </span>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={!missing.length}
                                    onClick={all}
                                >
                                    {t("selectMissing")} · {missing.length}
                                </Button>
                            </div>
                            {!!differences.length && (
                                <details>
                                    <summary>
                                        {t("keepExtra")} · {differences.length}
                                    </summary>
                                    <pre>
                                        {differences
                                            .map(
                                                (p) =>
                                                    managers[p.manager][0] +
                                                    " · " +
                                                    p.id +
                                                    " " +
                                                    p.version,
                                            )
                                            .join("\n")}
                                    </pre>
                                </details>
                            )}
                            {state && !rows.length && <EmptyState>{t("empty")}</EmptyState>}
                            {!!rows.length && (
                                <>
                                    <PackageTable
                                        lang={lang}
                                        selectLabel={t("selectMissing")}
                                        disabled={!missing.length}
                                        checked={
                                            !chosen.length
                                                ? false
                                                : chosen.length === missing.length
                                                  ? true
                                                  : "indeterminate"
                                        }
                                        onToggle={chosen.length === missing.length ? unselect : all}
                                        target={t("targetVersion")}
                                        fourth={t("stateLabel")}
                                        last={t("actionTitle")}
                                    >
                                        {visible.map(({ item, local, state: status }, index) => {
                                            const key = targetKey(item);
                                            const action = t(
                                                status === "differentSource"
                                                    ? "sourceReview"
                                                    : "reviewOptions",
                                            );
                                            const hint =
                                                status === "unsupported"
                                                    ? t(
                                                          state?.available.has(item.manager)
                                                              ? "localOnly"
                                                              : "enableFirst",
                                                      )
                                                    : status === "absent" && item.version
                                                      ? t("savedVersion") + " · " + item.version
                                                      : status === "differentSource"
                                                        ? local?.source
                                                        : status === "differentVersion"
                                                          ? t("keepVersion")
                                                          : undefined;
                                            return (
                                                <PackageLine
                                                    key={key}
                                                    id={key}
                                                    name={item.id}
                                                    source={item.source}
                                                    current={local?.version ?? ""}
                                                    latest={
                                                        status === "absent"
                                                            ? t("currentVersion")
                                                            : item.version || t("currentVersion")
                                                    }
                                                    kind={t(status)}
                                                    hint={hint}
                                                    manager={item.manager}
                                                    original={original}
                                                    disabled={status !== "absent"}
                                                    checked={keys.has(key)}
                                                    onToggle={toggle}
                                                >
                                                    {item.manager === "brew" &&
                                                        chooseVersion &&
                                                        (status === "differentSource" ||
                                                            status === "differentVersion") && (
                                                            <Button
                                                                variant="outline"
                                                                size="sm"
                                                                value={page * size + index}
                                                                disabled={busy}
                                                                onClick={options}
                                                                aria-label={
                                                                    action + " · " + item.id
                                                                }
                                                            >
                                                                {action}
                                                            </Button>
                                                        )}
                                                    {current.kind === "collection" && (
                                                        <Button
                                                            value={key}
                                                            onClick={drop}
                                                            size="icon-sm"
                                                            title={t("dropItem") + " · " + item.id}
                                                            variant="ghost"
                                                        >
                                                            <Trash2 />
                                                        </Button>
                                                    )}
                                                </PackageLine>
                                            );
                                        })}
                                    </PackageTable>
                                    <PageControls
                                        lang={lang}
                                        page={page}
                                        total={rows.length}
                                        size={size}
                                        change={move}
                                    />
                                    <SelectionBar
                                        lang={lang}
                                        count={chosen.length}
                                        outside={hidden}
                                        clear={unselect}
                                        review={prepare}
                                        action={t(loading ? "checking" : "planCheck")}
                                        disabled={busy || loading}
                                    />
                                </>
                            )}
                        </fieldset>
                    </div>
                </div>
            </div>
        </div>
    );
}
