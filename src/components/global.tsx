import { invoke } from "@tauri-apps/api/core";
import { CircleArrowUp, Download, RefreshCw, Search } from "lucide-react";
import { Dialog } from "radix-ui";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { InventoryBody, InventoryScroll } from "@/components/inventory-list";
import { PageHeader } from "@/components/ui/page-header";
import {
    cachedInventory,
    type Entry,
    forgetInventory,
    type Inventory,
    keyFor,
    matchesEntry,
    onBackgroundInventory,
    readInventory,
    recordSkillCheck,
    reviewedEntry,
    useSkillCheck,
} from "@/global-inventory";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";
import { pages } from "@/navigation-cache";

import { GlobalBatch } from "./global-batch";
import { CachedVersions, type Operation, PackageControls, type RunAction } from "./global-controls";
import { GlobalMetadata } from "./global-metadata";
import { Watch } from "./library";
import { type Locale, type Manager, ManagerIcon, managers, type View, viewLabel } from "./managers";
import { type Submit } from "./operation-queue";
import { Side, type SideProps } from "./side";
import { StartOllama } from "./start-ollama";
import { TagFilter } from "./tag-filter";
import { Button } from "./ui/button";
import { DialogSurface } from "./ui/dialog";
import { Input } from "./ui/input";
import { FavoriteButton, InstalledShortcut, PinBadge } from "./ui/package-tools";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "./ui/select";
import { EmptyState } from "./ui/selection";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { useGlobalRows } from "./use-global-rows";

type Plan = {
    location?: string[];
    versions?: string[];
    op: Operation;
    id: string;
    command: string;
};

type Scope = {
    siblings: Manager[];
    visit: (source: Manager, view: View) => void;
    interpreter?: string;
};
function SiblingMatches({ siblings, visit, interpreter, query }: Scope & { query: string }) {
    const term = query.trim().toLowerCase();
    const [counts, set] = useState<Partial<Record<Manager, number>>>({});
    useEffect(() => {
        let active = true;
        const timer = setTimeout(() => {
            void Promise.all(
                siblings.map(async (m) => {
                    const path = m === "pip" ? interpreter : undefined;
                    const data =
                        cachedInventory(m, path) ??
                        (await readInventory(m, path, false).catch(() => undefined));
                    return [m, data?.items.filter((p) => matchesEntry(p, term)).length] as const;
                }),
            ).then((pairs) => {
                if (active) {
                    return set(Object.fromEntries(pairs));
                }
                return undefined;
            });
        }, 300);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [term, siblings, interpreter]);
    const open = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const m = siblings.find((k) => k === e.currentTarget.value);
            if (m) {
                pages.set(JSON.stringify([m, m === "pip" ? interpreter : undefined, "installed"]), {
                    query,
                    focus: "",
                });
                visit(m, "installed");
            }
        },
        [query, visit, siblings, interpreter],
    );
    return (
        <div className="flex min-h-7 shrink-0 gap-1 overflow-x-auto">
            {siblings.map((m) =>
                counts[m] ? (
                    <Button variant="ghost" size="sm" key={m} value={m} onClick={open}>
                        {managers[m][0]} · {counts[m]}
                    </Button>
                ) : null,
            )}
        </div>
    );
}
export function GlobalPackages({
    activeKeys,
    back,
    siblings,
    visit,
    interpreter,
    submit,
    reserved,
    invalidateManager,
    revision,
    python,
    selectPython,
    original,
    reportUpdates,
    lang,
    manager,
    view,
    side,
    drag,
    reveal,

    following,
    toggle,
}: Scope &
    Locale &
    SideProps & {
        activeKeys?: string[];
        back?: () => void;
        submit: Submit;
        reserved: Set<string>;
        invalidateManager: (manager: Manager) => void;
        revision: number;
        python?: string;
        selectPython: (path: string) => void;
        original: boolean;
        reportUpdates: (manager: Manager, count: number) => void;
        manager: Manager;
        following: string[];
        toggle: (repository: string) => void;
        view: View;
    }) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const [inventory, receive] = useState<Inventory | undefined>(() =>
        cachedInventory(manager, python),
    );
    const [verified, verify] = useState(false);
    const pageKey = JSON.stringify([manager, python, view]);
    const [catalog, results] = useState<Entry[] | undefined>(() => pages.get(pageKey)?.catalog);
    const [query, search] = useState(() => pages.get(pageKey)?.query ?? "");
    const [focus, select] = useState(() => pages.get(pageKey)?.focus ?? "");
    useEffect(() => {
        pages.set(pageKey, { catalog, query, focus });
    }, [pageKey, catalog, query, focus]);
    const [plan, preview] = useState<Plan>();

    const [error, fail] = useState("");
    const [pending, wait] = useState(true);
    const [checking, markChecking] = useState(false);

    const bunx = manager === "bunx";

    const [autoChecked, setChecked] = useState(false);
    const npx = manager === "npx";
    const uvx = manager === "uvx";
    const skills = manager === "skills";
    const checkedSkills = useSkillCheck(skills ? inventory : undefined);
    const data = checkedSkills ?? inventory;
    const checked = skills ? !!checkedSkills : autoChecked;

    const store = manager === "mas";
    const ollama = manager === "ollama";
    const browse = view === "catalog";
    const updates = view === "updates";
    const shouldCheck =
        !skills && (updates || (!ollama && (view === "installed" || view === "favorites")));
    const generation = React.useRef(0);
    const loading = React.useRef(false);
    const invalidate = useCallback(() => {
        loading.current = false;
        generation.current++;
    }, []);
    const selection = React.useRef(0);
    const clearSelection = useCallback(() => {
        selection.current++;
    }, []);
    const load = useCallback(
        async (check: boolean) => {
            setChecked(false);
            verify(false);
            loading.current = true;
            const ticket = ++generation.current;
            try {
                if (check) {
                    markChecking(true);
                }
                const first = await readInventory(manager, python, check);
                if (ticket !== generation.current) {
                    return;
                }
                receive(first);
                verify(true);
                fail(first.notice);
                setChecked(check && !first.notice);
            } catch (err) {
                if (ticket === generation.current) {
                    fail(String(err));
                }
            } finally {
                if (ticket === generation.current) {
                    loading.current = false;
                    markChecking(false);
                    wait(false);
                }
            }
        },
        [manager, python],
    );
    useEffect(() => {
        const timer = window.setTimeout(() => {
            if (revision) {
                wait(true);
            }
            void load(shouldCheck);
        }, 0);
        return () => {
            invalidate();
            clearSelection();
            window.clearTimeout(timer);
        };
    }, [load, shouldCheck, invalidate, clearSelection, revision]);
    useEffect(() => {
        if (!shouldCheck) {
            return undefined;
        }
        return onBackgroundInventory(manager, python, (next) => {
            if (loading.current) {
                invalidate();
                markChecking(false);
                wait(false);
                fail("");
            }
            receive(next);
            verify(true);
            setChecked(true);
        });
    }, [manager, python, shouldCheck, invalidate]);
    const prefix = "@" + manager + ":";
    const repos = React.useMemo(
        () =>
            following
                .filter((id) => !id.includes(":") || id.startsWith(prefix))
                .map((id) => (id.startsWith(prefix) ? id.slice(prefix.length) : id)),
        [following, prefix],
    );
    const followRepo = useCallback(
        (repo: string) => toggle(following.includes(repo) ? repo : prefix + repo),
        [following, prefix, toggle],
    );
    const [preparing, prepare] = useState(false);
    const refresh = useCallback(() => {
        wait(true);
        preview(undefined);

        void load(
            shouldCheck || (browse && (store || manager === "android" || manager === "mise")),
        );
    }, [load, shouldCheck, browse, store, manager]);
    const edit = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        selection.current++;
        search(e.target.value);
        preview(undefined);
        results(undefined);
        select("");
    }, []);
    const lookup = useCallback(
        async (e: React.FormEvent) => {
            e.preventDefault();
            if (!query.trim() || pending) {
                return;
            }
            wait(true);
            fail("");
            try {
                const ticket = ++selection.current;
                const matches = await invoke<Entry[]>("search_global", { manager, query });
                if (ticket === selection.current) {
                    results(matches);
                    reveal();
                }
            } catch (err) {
                fail(String(err));
            } finally {
                wait(false);
            }
        },
        [manager, query, pending, reveal],
    );
    const {
        tagFilter,
        rows,
        resolve,
        installedEntries,
        updateCount,
        starred,
        star,
        pinVersion,
        toggleHold,
    } = useGlobalRows(manager, view, data, catalog, query);
    useEffect(() => {
        if (checked) {
            reportUpdates(manager, updateCount);
        }
    }, [checked, manager, reportUpdates, updateCount]);

    const raw = rows.find((p) => p.id === focus) ?? rows[0];

    const item = raw && resolve(raw);

    const choose = useCallback(
        (e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => {
            if (
                !(e.target instanceof Element) ||
                !e.currentTarget.contains(e.target) ||
                e.target.closest(".row-actions")
            ) {
                return;
            }
            if ("key" in e) {
                if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) {
                    return;
                }
                e.preventDefault();
            }
            selection.current++;
            select(e.currentTarget.dataset.id ?? "");
            preview(undefined);

            reveal();
        },
        [reveal],
    );

    const cancel = useCallback(() => preview(undefined), []);
    const run = useCallback<RunAction>(
        async (op, id, rowId) => {
            if (op === "open") {
                void invoke("open_website", {
                    address: "https://apps.apple.com/app/id" + id,
                }).catch((err) => fail(String(err)));
                return;
            }
            const selected = ++selection.current;
            select(rowId);
            preview(undefined);

            reveal();
            if (op === "details") {
                return;
            }
            if (manager !== "npx" && !uvx && (op === "pin" || op === "unpin")) {
                const entry = data?.items.find((p) => p.id === id);
                if (entry) {
                    toggleHold(entry, op === "pin");
                }
                return;
            }
            if (uvx && (op === "pin" || op === "unpin")) {
                const cached = data?.items.find((p) => p.id === id);
                if (cached) {
                    pinVersion(id, op === "pin" ? cached.current : "");
                }
                return;
            }
            invalidate();
            markChecking(false);
            fail("");
            wait(true);
            try {
                prepare(true);
                const command = await invoke<string>("global_action", {
                    python: data?.python?.selected,
                    manager,
                    op,
                    id,
                    confirmed: null,
                });
                if (selected === selection.current) {
                    const reviewed =
                        op === "upgrade" || op === "remove"
                            ? data?.items.find((p) => p.id === id)
                            : undefined;
                    preview({
                        op,
                        id,
                        command,
                        ...(reviewed && reviewedEntry(reviewed)),
                    });
                }
            } catch (err) {
                if (selected === selection.current) {
                    fail(String(err));
                }
            } finally {
                prepare(false);
                wait(false);
            }
        },
        [manager, reveal, uvx, data, pinVersion, invalidate, toggleHold],
    );
    const [adding, setAdding] = useState(false);
    const [model, setModel] = useState(() => pages.get("modelDraft")?.query ?? "");
    const editModel = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.currentTarget.value;
        setModel(value);
        pages.set("modelDraft", { query: value, focus: "" });
    }, []);
    const download = useCallback(
        (e: React.FormEvent) => {
            e.preventDefault();
            const name = model.trim();
            if (name && !pending) {
                setAdding(false);
                void run("install", name, name);
            }
        },
        [model, pending, run],
    );
    const begin = useCallback(() => void run("check", "", ""), [run]);
    const jobKey = useCallback(
        (id: string) => JSON.stringify([manager, data?.python?.selected, id]),
        [manager, data],
    );
    const confirm = useCallback(() => {
        if (!plan || reserved.has(jobKey(plan.id))) {
            return;
        }
        fail("");
        preview(undefined);
        submit({
            manager,
            snapshotPython: data?.python?.selected,
            intents: [
                {
                    id: plan.id,
                    op:
                        plan.op === "install" || plan.op === "remove" || plan.op === "upgrade"
                            ? plan.op
                            : "manual",
                    current: plan.versions?.[0],
                    latest: plan.versions?.[1],
                    location: plan.location,
                    python: data?.python?.selected,
                },
            ],
            guard: plan.op === "remove" ? "removal" : undefined,
            keys: [jobKey(plan.id)],
            title: plan.command,
            run: async () => {
                const output = await invoke<string>("global_action", {
                    python: data?.python?.selected,
                    manager,
                    op: plan.op,
                    id: plan.id,
                    confirmed: plan.command,
                    versions: plan.versions,
                    location: plan.location,
                }).finally(() => {
                    if (plan.op !== "check") {
                        forgetInventory(manager, data?.python?.selected ?? python);
                        invalidateManager(manager);
                    }
                });

                if (plan.op === "check") {
                    recordSkillCheck(data?.items, output);
                }
            },
        });
    }, [plan, submit, manager, python, data, invalidateManager, jobKey, reserved]);
    const missed = error.startsWith("unchecked: ")
        ? error.slice("unchecked: ".length).split(", ")
        : (bunx || npx) && error.startsWith("npm view: ")
          ? error.slice("npm view: ".length).split(", ")
          : [];
    useIssue(
        managers[manager][0],
        error === "modelCheck" || error === "ollamaOffline" || error === "sdkLicense"
            ? t(error)
            : ollama && error === "invalid"
              ? t("modelInvalid")
              : error.startsWith("CLI: ")
                ? t("missingTool") + " · " + error.slice(5)
                : missed.length
                  ? t("uncheckedPackages") + " · " + missed.length + "\n" + missed.join("\n")
                  : error === "diskDenied"
                    ? t("diskDenied")
                    : error === "skillExists"
                      ? t("skillExists")
                      : error === "skillLink"
                        ? t("skillLink")
                        : error === "invalid"
                          ? t("exactPackage")
                          : error === "stale"
                            ? t("stale")
                            : error,
    );
    const showInstalled = useCallback(() => visit(manager, "installed"), [visit, manager]);
    const noUpdates = updates && checked && !error && !query && !tagFilter.index && !rows.length;
    const disabled = pending;
    const actionsDisabled = disabled || !verified;
    const hint = ollama
        ? "modelName"
        : manager === "go"
          ? "goQuery"
          : manager === "dart" || manager === "uv" || uvx || manager === "pip" || manager === "pipx"
            ? "exactPackage"
            : skills
              ? "searchSkills"
              : "search";
    return (
        <>
            <section className="global-packages">
                <PageHeader
                    activity={(pending || checking) && !preparing ? t("checking") : ""}
                    back={back}
                    backLabel={t("back")}
                    title={t(viewLabel(manager, view))}
                    count={rows.length}
                >
                    {ollama && error === "ollamaOffline" && (
                        <StartOllama lang={lang} ready={refresh} />
                    )}
                    {!browse && (
                        <Button
                            size="icon"
                            variant="ghost"
                            title={t("refresh")}
                            aria-label={t("refresh")}
                            onClick={refresh}
                            disabled={disabled || checking}
                        >
                            <RefreshCw />
                        </Button>
                    )}
                </PageHeader>
                {data?.python && (
                    <div className="python-context">
                        <Select
                            value={data.python.selected}
                            onValueChange={selectPython}
                            disabled={pending}
                        >
                            <SelectTrigger
                                aria-label={t("pythonInterpreter")}
                                title={data.python.selected}
                                className="w-full min-w-0"
                            >
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectGroup>
                                    {data.python.paths.map((path) => (
                                        <SelectItem key={path} value={path}>
                                            {path}
                                        </SelectItem>
                                    ))}
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                        <p>{t(data.python.writable ? "pipGlobal" : "pipProtected")}</p>
                    </div>
                )}
                {browse ? (
                    <form className="bar flex-wrap" onSubmit={lookup}>
                        <Input
                            className="flex-1"
                            value={query}
                            onChange={edit}
                            placeholder={t(hint)}
                            aria-label={t(hint)}
                        />
                        <Button type="submit" disabled={disabled || !query.trim()}>
                            <Search />
                            {t("search")}
                        </Button>
                    </form>
                ) : (
                    <div className="bar inventory-tools">
                        <div className="search">
                            <Search />
                            <Input
                                type="search"
                                aria-label={t("search")}
                                placeholder={t("search")}
                                value={query}
                                onChange={edit}
                            />
                        </div>
                        <div className="filter-actions">
                            <TagFilter lang={lang} filter={tagFilter} />
                            {ollama && view === "installed" && (
                                <Dialog.Root open={adding} onOpenChange={setAdding}>
                                    <Dialog.Trigger asChild>
                                        <Button>
                                            <Download />
                                            {t("downloadModel")}
                                        </Button>
                                    </Dialog.Trigger>
                                    <DialogSurface>
                                        <Dialog.Title>{t("downloadModel")}</Dialog.Title>
                                        <Dialog.Description>{t("modelHint")}</Dialog.Description>
                                        <form className="bar flex-wrap" onSubmit={download}>
                                            <Input
                                                className="flex-1"
                                                aria-label={t("modelName")}
                                                placeholder={t("modelName")}
                                                value={model}
                                                onChange={editModel}
                                            />
                                            <Button
                                                type="submit"
                                                disabled={
                                                    pending ||
                                                    !model.trim() ||
                                                    reserved.has(jobKey(model.trim()))
                                                }
                                            >
                                                {t("check")}
                                            </Button>
                                            <Dialog.Close asChild>
                                                <Button variant="outline" type="button">
                                                    {t("cancel")}
                                                </Button>
                                            </Dialog.Close>
                                        </form>
                                    </DialogSurface>
                                </Dialog.Root>
                            )}

                            {skills && updates && (
                                <Button
                                    value="check"
                                    onClick={begin}
                                    disabled={
                                        actionsDisabled || !data?.items.some((p) => p.managed)
                                    }
                                >
                                    {t("checkGlobal")}
                                </Button>
                            )}
                        </div>
                    </div>
                )}
                {view === "installed" && !!query.trim() && !!siblings.length && (
                    <SiblingMatches
                        key={query}
                        query={query}
                        siblings={siblings}
                        visit={visit}
                        interpreter={interpreter}
                    />
                )}

                {browse && manager === "android" && <p>{t("sdkHint")}</p>}
                {browse && manager === "rustup" && <p>{t("rustupHint")}</p>}
                {manager === "mise" && <p>{t("miseHint")}</p>}
                {manager === "pnpm" && item && !item.managed && <p>{t("pnpmHint")}</p>}
                {browse && manager === "go" && <p>{t("goHint")}</p>}
                {browse && manager === "dart" && <p>{t("dartHint")}</p>}
                {bunx && <p>{t("bunxHint")}</p>}
                {npx && <p>{t("cacheHint")}</p>}
                {uvx && <p>{t("uvxHint")}</p>}
                {skills && browse && <p>{t("skillHint")}</p>}
                {updates && !bunx && !ollama && (
                    <GlobalBatch
                        key={JSON.stringify([
                            manager,
                            data?.python?.selected,
                            query,
                            tagFilter.index,
                        ])}
                        manager={manager}
                        lang={lang}
                        rows={rows}
                        resolve={resolve}
                        python={data?.python?.selected}
                        submit={submit}
                        invalidate={invalidateManager}
                        jobKey={jobKey}
                        reserved={reserved}
                        disabled={actionsDisabled}
                    />
                )}
                {skills && updates && !checked && <p>{t("skillCheck")}</p>}
                {store && <p>{t("storeHint")}</p>}

                {!rows.length &&
                    !pending &&
                    !error &&
                    (!browse || catalog) &&
                    !(skills && updates && !checked) && (
                        <EmptyState>{t(noUpdates ? "fresh" : "empty")}</EmptyState>
                    )}
                <InventoryScroll ready={rows.length > 0} route={pageKey} filter={query}>
                    {!!rows.length && (
                        <Table className="inventory">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>{t(ollama ? "model" : "name")}</TableHead>
                                    <TableHead>
                                        {t(
                                            ollama
                                                ? "modelSize"
                                                : skills && browse
                                                  ? "installs"
                                                  : "version",
                                        )}
                                    </TableHead>
                                    <TableHead aria-label={t("actions")} />
                                </TableRow>
                            </TableHeader>
                            <InventoryBody items={rows}>
                                {(p) => {
                                    const favorite = starred.has(keyFor(manager, p));

                                    const entry = resolve(p);
                                    return (
                                        <TableRow
                                            key={p.id}
                                            data-id={p.id}
                                            data-state={raw?.id === p.id ? "selected" : undefined}
                                            tabIndex={0}
                                            onKeyDown={choose}
                                            onClick={choose}
                                        >
                                            <TableCell>
                                                <div className="pkg">
                                                    <ManagerIcon
                                                        manager={manager}
                                                        original={original}
                                                    />
                                                    <div className="identity">
                                                        <div>
                                                            <b title={p.name}>{p.name}</b>
                                                            {ollama && p.origin && (
                                                                <span
                                                                    className="tag"
                                                                    title={
                                                                        t("downloadSource") +
                                                                        " · " +
                                                                        p.origin
                                                                    }
                                                                >
                                                                    {p.origin}
                                                                </span>
                                                            )}
                                                            <PinBadge
                                                                manager={manager}
                                                                item={p}
                                                                lang={lang}
                                                            />
                                                        </div>
                                                        <small>
                                                            {p.detail ||
                                                                p.path ||
                                                                managers[manager][0]}
                                                        </small>
                                                    </div>
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="version">
                                                    <span>{p.current}</span>
                                                    {!!p.latest && (
                                                        <strong>
                                                            {p.current && <CircleArrowUp />}
                                                            {p.latest}
                                                        </strong>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="row-actions">
                                                    <FavoriteButton
                                                        lang={lang}
                                                        active={favorite}
                                                        value={keyFor(manager, p)}
                                                        name={p.name}
                                                        onClick={star}
                                                    />
                                                    <PackageControls
                                                        menu
                                                        entry={entry}
                                                        focus={p.id}
                                                        manager={manager}
                                                        installed={
                                                            installedEntries.has(p) ||
                                                            installedEntries.has(entry)
                                                        }
                                                        disabled={
                                                            actionsDisabled ||
                                                            reserved.has(jobKey(entry.id))
                                                        }
                                                        lang={lang}
                                                        run={run}
                                                    />
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    );
                                }}
                            </InventoryBody>
                        </Table>
                    )}
                </InventoryScroll>
            </section>
            {side && (
                <Side
                    label={t("details")}
                    drag={drag}
                    activity={
                        preparing || (item && activeKeys?.includes(jobKey(item.id)))
                            ? t("updating")
                            : undefined
                    }
                >
                    <div className="tool-info">
                        {plan ? (
                            <div className="plan">
                                <h2>{t("preview")}</h2>
                                <pre>{plan.command}</pre>
                                {npx && (plan.op === "pin" || plan.op === "unpin") && (
                                    <p>{t("cacheSwitch")}</p>
                                )}
                                {uvx && (
                                    <p>{t(plan.op === "remove" ? "uvxCleanHint" : "uvxPrepare")}</p>
                                )}
                                {skills && <p>{t("npxHint")}</p>}
                                {skills && plan.op === "remove" && <p>{t("skillRemoval")}</p>}
                                <div className="batch">
                                    <Button
                                        disabled={actionsDisabled || reserved.has(jobKey(plan.id))}
                                        onClick={confirm}
                                    >
                                        {t("confirm")}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        disabled={actionsDisabled}
                                        onClick={cancel}
                                    >
                                        {t("cancel")}
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <>
                                {!item &&
                                    !pending &&
                                    (noUpdates ? (
                                        <InstalledShortcut
                                            lang={lang}
                                            manager={manager}
                                            open={showInstalled}
                                        />
                                    ) : (
                                        <EmptyState>{t("choosePackage")}</EmptyState>
                                    ))}
                                {item && (
                                    <>
                                        <div className="package-heading">
                                            <ManagerIcon manager={manager} original={original} />
                                            <h2>{item.name}</h2>
                                            {(item.protected || item.mise_request) && (
                                                <div className="package-badges">
                                                    <PinBadge
                                                        manager={manager}
                                                        item={item}
                                                        lang={lang}
                                                    />
                                                </div>
                                            )}
                                            <PackageControls
                                                entry={item}
                                                checkUpdates={refresh}
                                                checked={checked}
                                                checking={checking || pending}
                                                focus={raw?.id ?? item.id}
                                                manager={manager}
                                                installed={
                                                    installedEntries.has(raw) ||
                                                    installedEntries.has(item)
                                                }
                                                disabled={
                                                    actionsDisabled || reserved.has(jobKey(item.id))
                                                }
                                                lang={lang}
                                                run={run}
                                            >
                                                <FavoriteButton
                                                    lang={lang}
                                                    active={starred.has(keyFor(manager, item))}
                                                    value={keyFor(manager, item)}
                                                    onClick={star}
                                                />
                                                <Watch
                                                    id={keyFor(manager, item)}
                                                    lang={lang}
                                                    following={following}
                                                    toggle={toggle}
                                                />
                                            </PackageControls>
                                        </div>
                                        {uvx && item.managed && item.cached && (
                                            <CachedVersions
                                                item={item}
                                                lang={lang}
                                                pinVersion={pinVersion}
                                                disabled={actionsDisabled}
                                            />
                                        )}
                                        <GlobalMetadata
                                            manager={manager}
                                            item={item}
                                            lang={lang}
                                            browse={browse}
                                            following={repos}
                                            toggle={followRepo}
                                        />
                                    </>
                                )}
                            </>
                        )}
                    </div>
                </Side>
            )}
        </>
    );
}
