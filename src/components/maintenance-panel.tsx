import { invoke } from "@tauri-apps/api/core";
import { Ellipsis } from "lucide-react";
import * as React from "react";

import type { Package } from "@/brew-package";
import { publishBackgroundInventory, readInventory } from "@/global-inventory";
import { useHealth } from "@/health";
import { labels, message } from "@/i18n";
import { publishIssue, useIssue } from "@/issues";
import { type Candidate, candidates, type Plan, prepareUpdates, reviewSaved } from "@/maintenance";
import type { Refresh } from "@/restore";
import type { Checkpoint } from "@/resume";
import { releaseKind } from "@/update-policy";

import { Segments } from "./choice";
import { Impact } from "./impact";
import { type Manager, managers } from "./managers";
import type { Submit } from "./operation-queue";
import { CommandCopies, SpaceReview } from "./storage-review";
import { Button } from "./ui/button";
import { ReviewDialog } from "./ui/dialog";
import {
    EmptyState,
    ItemName,
    PackageLine,
    PackageTable,
    PageControls,
    SelectionBar,
} from "./ui/selection";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export type Workspace = {
    original: boolean;
    navigation: ReturnType<typeof import("./dashboard").useDashboardState>;
    lang: number;
    installed: Package[];
    brewUpdates: Package[];
    reserved: Set<string>;
    busy: boolean;
    python?: string;
    stale: boolean;
    submit: Submit;
    refresh: Refresh;
    recovery: Checkpoint[];
    discard: (row?: Checkpoint) => void;
    results: Checkpoint[];
};
type Props = Workspace & { page: number; ids: Manager[]; change: (index: number) => void };
const kinds = ["allKinds", "majorChange", "minorChange", "patchChange", "other"] as const;
const filterNames = ["allKinds", "shortMajor", "shortMinor", "shortPatch", "other"] as const;
const pageSize = 50;
const toolName = (m: Manager) => managers[m][0];

function useProbe(
    command: "manager_paths" | "manager_versions",
    ids: Manager[],
    python: string | undefined,
    label: string,
) {
    const [revision, retry] = React.useReducer((n: number) => n + 1, 0);
    const [response, set] = React.useState<{
        ids: Manager[];
        python?: string;
        revision: number;
        data?: Record<string, string>;
        error?: string;
    }>();
    React.useEffect(() => {
        let active = true;
        void invoke<Record<string, string>>(command, { installed: ids, python })
            .then((data) => {
                if (active) {
                    set({ ids, python, revision, data: data ?? {} });
                }
                return undefined;
            })
            .catch((e) => {
                if (active) {
                    set({ ids, python, revision, error: String(e) });
                }
            });
        return () => {
            active = false;
        };
    }, [command, ids, python, revision]);
    const current =
        response?.ids === ids && response.python === python && response.revision === revision
            ? response
            : undefined;
    useIssue(label, current?.error ?? "");
    return { data: current?.data, retry, failed: !!current?.error, pending: !current };
}
function Health({ ids, lang, python, busy, refresh, stale, original }: Props) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const health = useHealth();
    const paths = useProbe("manager_paths", ids, python, t("healthCenter") + " · PATH");
    const versions = useProbe(
        "manager_versions",
        ids,
        python,
        t("healthCenter") + " · " + t("version"),
    );
    const retry = React.useCallback(() => {
        if (paths.failed) {
            paths.retry();
        }
        if (versions.failed) {
            versions.retry();
        }
    }, [paths, versions]);
    const date = (n?: number) =>
        n
            ? new Date(n).toLocaleString(["en", "ru", "uk"][lang], {
                  dateStyle: "short",
                  timeStyle: "medium",
              })
            : "—";
    const check = React.useCallback(
        async (e: React.MouseEvent<HTMLButtonElement>) => {
            const m = e.currentTarget.value as Manager;
            if (m === "brew") {
                await refresh(m);
                return;
            }
            const path = m === "pip" ? python : undefined;
            const source = toolName(m) + " · " + labels.healthCenter[lang];
            try {
                const updates = m !== "skills" && m !== "ollama";
                const data = await readInventory(m, path, updates);
                publishBackgroundInventory(m, path, data, updates);
                publishIssue(source, data.notice || "");
            } catch (error) {
                publishIssue(source, String(error));
            }
        },
        [refresh, lang, python],
    );
    return (
        <>
            {(paths.failed || versions.failed) && (
                <EmptyState label={t("retryCheck")} reset={retry}>
                    {[paths.failed && "PATH", versions.failed && t("version")]
                        .filter(Boolean)
                        .join(", ")}{" "}
                    · {t("noData")}
                </EmptyState>
            )}
            <Table className="work-table health-table">
                <TableHeader>
                    <TableRow>
                        {(
                            [
                                "manager",
                                "version",
                                "lastAttempt",
                                "duration",
                                "stateLabel",
                                "actionTitle",
                            ] as const
                        ).map((k) => (
                            <TableHead key={k}>{t(k)}</TableHead>
                        ))}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {ids.map((m) => {
                        const stat = health(m, python);
                        const error = stat.error || (m === "brew" && stale);
                        const action = t(error ? "retryCheck" : "check");
                        return (
                            <TableRow key={m}>
                                <TableCell>
                                    <ItemName
                                        manager={m}
                                        original={original}
                                        name={toolName(m)}
                                        source={
                                            paths.data?.[m] ?? (paths.pending ? "…" : t("noData"))
                                        }
                                    />
                                </TableCell>
                                <TableCell>
                                    {versions.data?.[m] ?? (versions.pending ? "…" : t("noData"))}
                                </TableCell>
                                <TableCell>
                                    {date(stat.attempt)}
                                    {error && (
                                        <small>
                                            {t("lastSuccess")} · {date(stat.success)}
                                        </small>
                                    )}
                                </TableCell>
                                <TableCell>
                                    {stat.duration === undefined
                                        ? "—"
                                        : stat.duration + " " + t("milliseconds")}
                                </TableCell>
                                <TableCell>
                                    <span
                                        className={
                                            stat.success && !stat.checking && !error
                                                ? "state-ok"
                                                : undefined
                                        }
                                    >
                                        {t(
                                            stat.checking
                                                ? "checking"
                                                : error
                                                  ? "checkFailed"
                                                  : stat.success
                                                    ? "readyState"
                                                    : "notChecked",
                                        )}
                                    </span>
                                </TableCell>
                                <TableCell>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        aria-label={action + " · " + toolName(m)}
                                        disabled={busy || stat.checking}
                                        value={m}
                                        onClick={check}
                                    >
                                        {action}
                                    </Button>
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </>
    );
}

type Review = {
    trigger: HTMLButtonElement;
    filter: number;
    plan: Plan;
    signature: string;
    checkpoint?: Checkpoint;
    major: boolean;
};
const revision = (p: Candidate) =>
    JSON.stringify([
        p.current,
        p.latest,
        p.source,
        p.entry?.path,
        p.entry?.digest,
        p.entry?.detail,
    ]);
const signature = (rows: Candidate[]) => JSON.stringify(rows.map((p) => [p.key, revision(p)]));
function UpdateReview({ props, recover }: { props: Props; recover: boolean }) {
    const {
        ids,
        brewUpdates,
        reserved,
        lang,
        python,
        busy,
        refresh,
        submit,
        installed,
        recovery,
        discard,
        change,
        stale,
        results,
    } = props;
    const t = (k: keyof typeof labels) => labels[k][lang];
    const health = useHealth();
    const options = React.useMemo(() => filterNames.map((k) => labels[k][lang]), [lang]);
    const available = React.useMemo(
        () => ids.filter((id) => !health(id, python).error && !health(id, python).checking),
        [ids, health, python],
    );
    const checking = ids.some((m) => health(m, python).checking);
    const partial =
        stale ||
        ids.some(
            (m) =>
                !available.includes(m) ||
                !health(m, python).success ||
                m === "skills" ||
                m === "ollama",
        );
    const rows = React.useMemo(
        () =>
            candidates(available, available.includes("brew") ? brewUpdates : [], reserved, python),
        [available, brewUpdates, reserved, python],
    );
    const { filter, choose, selected, pick } = props.navigation;
    const [offset, move] = React.useState(0);
    const [detail, inspect] = React.useState<{ item: Candidate; trigger: HTMLButtonElement }>();
    const closeDetails = React.useCallback(() => inspect(undefined), []);
    const [review, show] = React.useState<Review>();
    const [agreed, agree] = React.useState(false);
    const [pending, wait] = React.useState(false);
    const [error, fail] = React.useState("");
    useIssue(t(recover ? "resumeQueue" : "updateCenter"), message(error, lang));
    const filtered = React.useMemo(
        () => rows.filter((p) => !filter || releaseKind(p.current, p.latest) === kinds[filter]),
        [filter, rows],
    );
    const chosen = React.useMemo(
        () =>
            selected.size
                ? rows.filter((p) => selected.has(p.key) && selected.get(p.key) === revision(p))
                : [],
        [rows, selected],
    );
    const page = Math.min(offset, Math.max(0, Math.ceil(filtered.length / pageSize) - 1));
    const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);
    const chosenKeys = React.useMemo(() => new Set(chosen.map((p) => p.key)), [chosen]);
    const hidden = chosen.length - filtered.filter((p) => chosenKeys.has(p.key)).length;
    const outside = chosen.length - hidden - visible.filter((p) => chosenKeys.has(p.key)).length;
    const allChecked = filtered.length > 0 && filtered.every((p) => chosenKeys.has(p.key));
    const valid =
        review &&
        review.filter === filter &&
        (recover
            ? review.checkpoint && recovery.includes(review.checkpoint)
            : signature(chosen) === review.signature) &&
        !busy &&
        !pending;
    if (review && !valid) {
        show(undefined);
    }
    const changeFilter = React.useCallback(
        (index: number) => {
            show(undefined);
            choose(index);
            move(0);
        },
        [choose],
    );
    const details = React.useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            const trigger = event.currentTarget;
            const item = rows.find((p) => p.key === trigger.value);
            if (item) {
                inspect({ item, trigger });
            }
        },
        [rows],
    );
    const select = React.useCallback(
        (items: Candidate[], on: boolean) => {
            pick((prev) => {
                const next = new Map(prev);
                for (const p of items) {
                    if (on) {
                        next.set(p.key, revision(p));
                    } else {
                        next.delete(p.key);
                    }
                }
                return next;
            });
            show(undefined);
        },
        [pick],
    );
    const toggle = React.useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            const key = event.currentTarget.value;
            const item = rows.find((p) => p.key === key);
            if (item) {
                select([item], !chosenKeys.has(key));
            }
        },
        [select, rows, chosenKeys],
    );
    const all = React.useCallback(() => select(filtered, true), [select, filtered]);
    const toggleAll = React.useCallback(
        () => select(filtered, !allChecked),
        [select, filtered, allChecked],
    );
    const clear = React.useCallback(() => {
        pick(new Map());
        show(undefined);
    }, [pick]);
    const reviewRows = React.useCallback(
        async (e: React.MouseEvent<HTMLButtonElement>) => {
            const trigger = e.currentTarget;
            const row = recover ? recovery[Number(e.currentTarget.value)] : undefined;
            wait(true);
            fail("");
            show(undefined);
            agree(false);
            try {
                if (row && (!ids.includes(row.manager) || (row.manager === "brew" && stale))) {
                    throw Error("stale");
                }
                const plan = row
                    ? await reviewSaved(row, installed, rows, refresh)
                    : await prepareUpdates(chosen, refresh);
                if (!plan.jobs.length) {
                    throw Error("stale");
                }
                show({
                    trigger,
                    filter,
                    plan,
                    signature: signature(chosen),
                    checkpoint: row,
                    major: row
                        ? releaseKind(row.current ?? "", row.latest ?? "") === "majorChange"
                        : chosen.some((p) => releaseKind(p.current, p.latest) === "majorChange"),
                });
            } catch (err) {
                fail(String(err instanceof Error ? err.message : err));
            } finally {
                wait(false);
            }
        },
        [recover, recovery, ids, stale, installed, rows, refresh, chosen, filter],
    );
    const confirm = React.useCallback(() => {
        if (
            !review ||
            !valid ||
            (review.major && !agreed) ||
            review.plan.jobs.some((j) => j.keys.some((k) => reserved.has(k)))
        ) {
            return;
        }
        submit(review.plan.jobs);
        if (review.checkpoint) {
            discard(review.checkpoint);
            if (recovery.length === 1) {
                change(0);
            }
        }
        clear();
    }, [review, valid, agreed, reserved, submit, discard, recovery.length, change, clear]);
    const accept = React.useCallback(() => agree((prev) => !prev), []);
    const dismiss = React.useCallback(() => {
        discard();
        change(0);
    }, [discard, change]);
    const cancel = React.useCallback(() => show(undefined), []);
    return (
        <>
            {recover ? (
                <>
                    <div className="summary-toolbar">
                        <p>{t("resumeHint")}</p>
                        <Button size="sm" variant="outline" onClick={dismiss}>
                            {t("discardQueue")}
                        </Button>
                    </div>
                    {recovery.map((r, i) => (
                        <div className="maintenance-row" key={JSON.stringify([r, i])}>
                            <div>
                                <strong>
                                    {toolName(r.manager)} · {r.id}
                                </strong>
                                <small>
                                    {t(r.state)} · {t(r.op === "manual" ? "manualReview" : r.op)}{" "}
                                    {r.current} {r.latest && " → " + r.latest}
                                </small>
                            </div>
                            {r.state !== "done" && r.op !== "manual" && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    aria-label={
                                        t("reviewQueue") +
                                        " · " +
                                        toolName(r.manager) +
                                        " · " +
                                        r.id
                                    }
                                    value={i}
                                    disabled={pending || busy}
                                    onClick={reviewRows}
                                >
                                    {t("reviewQueue")}
                                </Button>
                            )}
                        </div>
                    ))}
                </>
            ) : (
                <>
                    <div className="work-tools">
                        <Segments
                            label={t("releaseKind")}
                            options={options}
                            value={filter}
                            change={changeFilter}
                        />
                        <span className="muted">
                            {t("shownRows")} · {filtered.length} / {rows.length}
                        </span>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={!filtered.length || pending || busy}
                            onClick={all}
                        >
                            {t("pickAll")} · {filtered.length}
                        </Button>
                    </div>
                    {partial && <p className="muted">{t("partialCheck")}</p>}
                    {!filtered.length ? (
                        <EmptyState>
                            {t(checking ? "checking" : filter || partial ? "empty" : "fresh")}
                        </EmptyState>
                    ) : (
                        <PackageTable
                            lang={lang}
                            fourth={t("releaseKind")}
                            last={t("detailsTitle")}
                            selectLabel={t("pickAll")}
                            checked={
                                allChecked
                                    ? true
                                    : filtered.some((p) => chosenKeys.has(p.key))
                                      ? "indeterminate"
                                      : false
                            }
                            onToggle={toggleAll}
                            disabled={pending || busy}
                        >
                            {visible.map((p) => (
                                <PackageLine
                                    key={p.key}
                                    id={p.key}
                                    onToggle={toggle}
                                    checked={chosenKeys.has(p.key)}
                                    disabled={pending || busy}
                                    name={p.name}
                                    source={
                                        p.source === p.entry?.id ? toolName(p.manager) : p.source
                                    }
                                    manager={p.manager}
                                    original={props.original}
                                    current={p.current}
                                    latest={p.latest}
                                    kind={t(
                                        filterNames[
                                            kinds.indexOf(releaseKind(p.current, p.latest))
                                        ],
                                    )}
                                >
                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        value={p.key}
                                        onClick={details}
                                        title={t("details") + " · " + p.name}
                                    >
                                        <Ellipsis />
                                    </Button>
                                </PackageLine>
                            ))}
                        </PackageTable>
                    )}
                    <PageControls
                        lang={lang}
                        page={page}
                        size={pageSize}
                        total={filtered.length}
                        change={move}
                    />
                    <SelectionBar
                        lang={lang}
                        count={chosen.length}
                        hidden={hidden}
                        outside={outside}
                        review={reviewRows}
                        clear={clear}
                        action={t(pending ? "checking" : "planCheck")}
                        disabled={pending || busy}
                    />
                    {detail && (
                        <ReviewDialog
                            lang={lang}
                            title={detail.item.name}
                            description={
                                toolName(detail.item.manager) +
                                " · " +
                                detail.item.current +
                                " → " +
                                detail.item.latest
                            }
                            trigger={detail.trigger}
                            cancel={closeDetails}
                        >
                            <code>{detail.item.source}</code>
                            {detail.item.entry?.path && <code>{detail.item.entry.path}</code>}
                            {detail.item.brew && (
                                <Impact
                                    item={detail.item.brew}
                                    installed={installed}
                                    lang={lang}
                                    expanded
                                />
                            )}
                        </ReviewDialog>
                    )}
                </>
            )}
            {valid && review && (
                <ReviewDialog
                    title={
                        t(recover ? "reviewQueue" : "planCheck") +
                        " · " +
                        (recover ? 1 : chosen.length)
                    }
                    description={recover ? t("resumeHint") : t("planScope")}
                    lang={lang}
                    trigger={review.trigger}
                    cancel={cancel}
                    confirm={confirm}
                    onConsent={review.major ? accept : undefined}
                    agreed={agreed}
                    disabled={review.major && !agreed}
                >
                    {review.checkpoint ? (
                        <p>
                            {toolName(review.checkpoint.manager)} · {review.checkpoint.id}{" "}
                            {review.checkpoint.current}{" "}
                            {review.checkpoint.latest && " → " + review.checkpoint.latest}
                        </p>
                    ) : (
                        chosen.map((p) => (
                            <div className="review-line" key={p.key}>
                                <ItemName
                                    name={p.name}
                                    source={toolName(p.manager)}
                                    manager={p.manager}
                                    original={props.original}
                                />
                                <span>
                                    {p.current} → {p.latest}
                                    {!!filter &&
                                        releaseKind(p.current, p.latest) !== kinds[filter] && (
                                            <small>{t("hiddenCount")}</small>
                                        )}
                                </span>
                            </div>
                        ))
                    )}
                    <pre>{review.plan.lines.join("\n")}</pre>
                </ReviewDialog>
            )}
            {!!results.length && <Results results={results} lang={lang} />}
        </>
    );
}
function Results({ results, lang }: { results: Checkpoint[]; lang: number }) {
    const [open, set] = React.useState(false);
    const [cursor, move] = React.useState(0);
    const page = Math.min(cursor, Math.max(0, Math.ceil(results.length / pageSize) - 1));
    const toggle = React.useCallback(
        (e: React.SyntheticEvent<HTMLDetailsElement>) => set(e.currentTarget.open),
        [],
    );
    return (
        <details onToggle={toggle}>
            <summary>
                {labels.queueResults[lang]} · {results.filter((r) => r.state === "done").length} /{" "}
                {results.length}
            </summary>
            {open && (
                <>
                    {results.slice(page * pageSize, (page + 1) * pageSize).map((r, i) => (
                        <div key={JSON.stringify([r.id, r.manager, i])} className="maintenance-row">
                            <div>
                                <code>
                                    {toolName(r.manager)} · {r.id}
                                </code>
                            </div>
                            <span>{labels[r.state][lang]}</span>
                        </div>
                    ))}
                    <PageControls
                        page={page}
                        lang={lang}
                        total={results.length}
                        size={pageSize}
                        change={move}
                    />
                </>
            )}
        </details>
    );
}
export default function MaintenancePanel(props: Props) {
    if (props.page === 2) {
        return <Health {...props} />;
    }
    if (props.page === 3) {
        return <CommandCopies {...props} />;
    }
    if (props.page === 4) {
        return <SpaceReview {...props} />;
    }
    return <UpdateReview key={props.page} props={props} recover={props.page === 5} />;
}
