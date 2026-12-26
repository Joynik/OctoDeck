import { invoke } from "@tauri-apps/api/core";
import { Box, CircleArrowUp, CircleCheck, CircleX, Clock3, Pin } from "lucide-react";
import * as React from "react";

import type { Package } from "@/brew-package";
import { PageHeader } from "@/components/ui/page-header";
import {
    applyPins,
    cachedInventory,
    type Inventory,
    onBackgroundInventory,
    readInventory,
} from "@/global-inventory";
import { historyManager } from "@/history";
import { labels } from "@/i18n";
import type { Activity, RecordEntry } from "@/operation-types";
import { saved } from "@/preferences";

import { Segments } from "./choice";
import type { Workspace } from "./maintenance-panel";
const MaintenancePanel = React.lazy(() => import("./maintenance-panel"));
import { DiskSummary } from "./disk-summary";
import {
    ecosystemMembers,
    ecosystemName,
    ecosystems,
    type Group,
    type Manager,
    ManagerIcon,
    managers,
    type ManagerStatus,
    membersFor,
} from "./managers";
import { Button } from "./ui/button";

type Summary = { installed: number; pinned: number; updates?: number };
export function useDashboardState() {
    const [page, change] = React.useState(0);
    const [filter, choose] = React.useState(0);
    const [selected, pick] = React.useState(new Map<string, string>());
    return { page, change, filter, choose, selected, pick };
}
type Props = Workspace & {
    lang: number;
    enabled: Group[];
    status: ManagerStatus;
    installed: Package[];
    lastCheck: number;
    updateCount: number;
    original: boolean;
    report: (m: Manager, count: number) => void;
    busy: boolean;
    showHistory: () => void;
    python?: string;
};
function summarize(m: Manager, data: Inventory, check: boolean): Summary {
    const items = applyPins(m, data.items, saved("uvxPins"), saved("localHolds"));
    return {
        installed: items.length,
        pinned: items.filter((p) => p.pinned).length,
        updates: check && !data.notice ? items.filter((p) => p.latest).length : undefined,
    };
}
function useSummaries(ids: Manager[], paused: boolean, report: Props["report"], python?: string) {
    const [data, set] = React.useState<Partial<Record<Manager, Summary>>>(() => {
        const cached: Partial<Record<Manager, Summary>> = {};
        for (const m of ids) {
            const snapshot = cachedInventory(m, m === "pip" ? python : undefined);
            if (snapshot) {
                cached[m] = summarize(m, snapshot, false);
            }
        }
        return cached;
    });
    const [failed, fail] = React.useState<Manager[]>([]);
    React.useEffect(() => {
        const subscriptions = ids.map((m) =>
            onBackgroundInventory(m, m === "pip" ? python : undefined, (inventory) => {
                set((prev) => ({
                    ...prev,
                    [m]: summarize(m, inventory, m !== "skills" && m !== "ollama"),
                }));
                fail((prev) => prev.filter((id) => id !== m));
            }),
        );
        return () => {
            for (const unsubscribe of subscriptions) {
                unsubscribe();
            }
        };
    }, [ids, python]);
    React.useEffect(() => {
        if (paused) {
            return undefined;
        }
        let stopped = false;
        let timer: number;
        const pending = ids.filter((m) => m !== "brew");
        async function next() {
            const m = pending.shift();
            if (!m || stopped) {
                return;
            }
            try {
                const check = m !== "ollama" && m !== "skills";
                const inventory = await readInventory(m, m === "pip" ? python : undefined, check);
                if (stopped) {
                    return;
                }
                const summary = summarize(m, inventory, check);
                if (summary.updates !== undefined) {
                    report(m, summary.updates);
                }
                set((prev) => ({ ...prev, [m]: summary }));
                fail((prev) => prev.filter((id) => id !== m));
            } catch {
                if (!stopped) {
                    fail((prev) => [...prev, m]);
                }
            }
            if (!stopped && pending.length) {
                timer = window.setTimeout(next, 250);
            }
        }
        timer = window.setTimeout(next, 350);
        return () => {
            stopped = true;
            window.clearTimeout(timer);
        };
    }, [ids, paused, report, python]);
    return { data, failed };
}

export default function Dashboard(props: Props) {
    const {
        lang,
        enabled,
        status,
        installed,
        updateCount,
        lastCheck,
        report,
        busy,
        showHistory,
        original,
        python,
    } = props;
    const { page, change } = props.navigation;
    const tabs = React.useMemo(
        () => [
            labels.dashboard[lang],
            labels.updateCenter[lang],
            labels.healthCenter[lang],
            labels.conflictView[lang],
            labels.spaceReview[lang],
        ],
        [lang],
    );
    const t = (key: keyof typeof labels) => labels[key][lang];
    const ids = React.useMemo(
        () => enabled.flatMap((g) => membersFor(g, status)),
        [enabled, status],
    );
    const { data, failed } = useSummaries(ids, busy, report, python);
    const [history, setHistory] = React.useState<RecordEntry[]>([]);
    React.useEffect(() => {
        if (busy) {
            return undefined;
        }
        let active = true;
        void invoke<Activity>("activity")
            .then((result) => {
                if (active) {
                    setHistory(result[0].slice(0, 5));
                }
                return undefined;
            })
            .catch(() => undefined);
        return () => {
            active = false;
        };
    }, [busy]);
    const [full, setFull] = React.useState(false);
    const mode = React.useCallback((index: number) => setFull(index === 1), []);
    const modes = React.useMemo(() => [labels.compact[lang], labels.detailed[lang]], [lang]);
    const rows = ids.map((id) => ({
        id,
        stats:
            id === "brew"
                ? lastCheck
                    ? {
                          installed: installed.length,
                          pinned: installed.filter((p) => p.pinned).length,
                          updates: updateCount,
                      }
                    : undefined
                : failed.includes(id)
                  ? undefined
                  : data[id],
    }));

    const sum = (key: keyof Summary, subset = rows) =>
        subset.some(({ stats }) => stats?.[key] !== undefined)
            ? subset.reduce((n, { stats }) => n + (stats?.[key] ?? 0), 0)
            : "—";
    return (
        <section className="dashboard">
            <div className="dashboard-inner">
                <PageHeader
                    activity={busy ? t("checking") : ""}
                    title={page === 5 ? t("resumeQueue") : (tabs[page] ?? t("dashboard"))}
                />
                <div className="maintenance-nav">
                    <Segments
                        navigation
                        label={t("dashboard")}
                        options={tabs}
                        value={page}
                        change={change}
                    />
                </div>
                {page !== 0 ? (
                    <React.Suspense fallback={t("loading")}>
                        <MaintenancePanel {...props} ids={ids} page={page} change={change} />
                    </React.Suspense>
                ) : (
                    <>
                        <div className="summary-totals">
                            {(["installed", "updates", "pinned"] as const).map((k) => {
                                const Icon = {
                                    installed: Box,
                                    updates: CircleArrowUp,
                                    pinned: Pin,
                                }[k];
                                return (
                                    <div key={k}>
                                        <Icon size={17} />
                                        <span>{t(k)}</span>
                                        <strong>{sum(k)}</strong>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="summary-toolbar">
                            <h2>{t("managerSections")}</h2>
                            <Segments
                                label={t("displayMode")}
                                options={modes}
                                value={Number(full)}
                                change={mode}
                            />
                        </div>
                        <div className="ecosystem-grid">
                            {(full ? ids : ecosystems(enabled)).map((id) => {
                                const members = full
                                    ? [id]
                                    : ecosystemMembers(id as Group, enabled, status);
                                const selected = rows.filter((row) => members.includes(row.id));
                                const name = full ? managers[id][0] : ecosystemName(id as Group);
                                return (
                                    <div key={id} className="ecosystem-stats">
                                        <ManagerIcon manager={id} original={original} />
                                        <b title={name}>{name}</b>
                                        {(["installed", "updates", "pinned"] as const).map((k) => {
                                            const Icon = {
                                                installed: Box,
                                                updates: CircleArrowUp,
                                                pinned: Pin,
                                            }[k];
                                            const amount = sum(k, selected);
                                            return (
                                                <span
                                                    key={k}
                                                    title={t(k)}
                                                    aria-label={t(k) + " " + amount}
                                                    className={
                                                        k === "updates" && Number(amount) > 0
                                                            ? "has-updates"
                                                            : undefined
                                                    }
                                                >
                                                    <Icon size={13} />
                                                    {amount}
                                                </span>
                                            );
                                        })}
                                    </div>
                                );
                            })}
                        </div>
                        <p className="muted">{t("partialTotals")}</p>
                        <DiskSummary ids={ids} paused={busy} lang={lang} />
                        <div className="bar">
                            <h2>{t("history")}</h2>
                            <Button variant="ghost" onClick={showHistory}>
                                {t("fullHistory")}
                            </Button>
                        </div>
                        {history.length ? (
                            history.map((h) => {
                                const Icon =
                                    h.state === "done"
                                        ? CircleCheck
                                        : h.state === "running"
                                          ? Clock3
                                          : CircleX;
                                return (
                                    <div key={h.id} className="summary-history">
                                        <Icon
                                            size={15}
                                            aria-label={t(h.state)}
                                            className={
                                                h.state === "done"
                                                    ? "good"
                                                    : h.state === "running"
                                                      ? "muted"
                                                      : "danger"
                                            }
                                        />
                                        <strong>{historyManager(h)}</strong>
                                        <code title={h.command}>
                                            {h.command.replace(/^\S+\s*/u, "")}
                                        </code>
                                        <small>
                                            {typeof h.duration_ms === "number"
                                                ? (h.duration_ms / 1000).toFixed(1) + " s"
                                                : "—"}
                                        </small>
                                        <time>{new Date(h.time).toLocaleString()}</time>
                                    </div>
                                );
                            })
                        ) : (
                            <small>{t("emptyHistory")}</small>
                        )}
                    </>
                )}
            </div>
        </section>
    );
}
