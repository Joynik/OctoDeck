import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import type { Package } from "@/brew-package";
import { readInventory } from "@/global-inventory";
import { labels } from "@/i18n";
import type { Activity, RecordEntry } from "@/operation-types";

import { DiskSummary } from "./disk-summary";
import {
    type Group,
    type Manager,
    ManagerIcon,
    managers,
    type ManagerStatus,
    membersFor,
    type View,
} from "./managers";
import { Button } from "./ui/button";

type Summary = { installed: number; pinned: number; updates?: number };
type Props = {
    lang: number;
    enabled: Group[];
    status: ManagerStatus;
    installed: Package[];
    updateCount: number;
    original: boolean;
    choose: (m: Manager, v: View) => void;
    report: (m: Manager, count: number) => void;
    busy: boolean;
    showHistory: () => void;
    python?: string;
};
function useSummaries(ids: Manager[], paused: boolean, report: Props["report"], python?: string) {
    const [data, set] = React.useState<Partial<Record<Manager, Summary>>>({});
    const [failed, fail] = React.useState<Manager[]>([]);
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
                const { items, notice } = await readInventory(
                    m,
                    m === "pip" ? python : undefined,
                    check,
                );
                if (stopped) {
                    return;
                }
                const updates = check && !notice ? items.filter((p) => p.latest).length : undefined;
                if (updates !== undefined) {
                    report(m, updates);
                }
                set((prev) => ({
                    ...prev,
                    [m]: {
                        installed: items.length,
                        pinned: items.filter((p) => p.pinned).length,
                        updates,
                    },
                }));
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

export default function Dashboard({
    lang,
    enabled,
    status,
    installed,
    updateCount,
    choose,
    report,
    busy,
    showHistory,
    original,
    python,
}: Props) {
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
                    setHistory(result[0].slice(0, 4));
                }
                return undefined;
            })
            .catch(() => undefined);
        return () => {
            active = false;
        };
    }, [busy]);
    const visit = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) =>
            choose(
                e.currentTarget.value as Manager,
                e.currentTarget.dataset.view === "updates" ? "updates" : "installed",
            ),
        [choose],
    );
    const rows = ids.map((id) => ({
        id,
        stats:
            id === "brew"
                ? {
                      installed: installed.length,
                      pinned: installed.filter((p) => p.pinned).length,
                      updates: updateCount,
                  }
                : data[id],
    }));
    const max = Math.max(1, ...rows.map(({ stats }) => stats?.installed ?? 0));
    const sum = (key: keyof Summary) =>
        rows.some(({ stats }) => stats?.[key] !== undefined)
            ? rows.reduce((n, { stats }) => n + (stats?.[key] ?? 0), 0)
            : "—";
    return (
        <section className="dashboard">
            <div className="dashboard-inner">
                <h1>{t("dashboard")}</h1>
                <div className="summary-totals">
                    {(["installed", "updates", "pinned"] as const).map((k) => (
                        <div key={k}>
                            <small>{t(k)}</small>
                            <strong>{sum(k)}</strong>
                        </div>
                    ))}
                </div>
                <div className="summary-row">
                    <h2>{t("managerSections")}</h2>
                    <small>{t("installed")}</small>
                    <small>{t("updates")}</small>
                </div>
                {rows.map(({ id, stats }) => (
                    <div className="summary-row" key={id}>
                        <Button variant="ghost" value={id} onClick={visit}>
                            <ManagerIcon manager={id} original={original} />
                            {managers[id][0]}
                        </Button>
                        <div>
                            {stats && (
                                <meter
                                    min={0}
                                    max={max}
                                    value={stats.installed}
                                    aria-label={t("installed")}
                                />
                            )}
                            {stats?.installed ?? "—"}
                        </div>
                        {stats?.updates ? (
                            <Button
                                variant="secondary"
                                value={id}
                                data-view="updates"
                                aria-label={managers[id][0] + " · " + t("updates")}
                                onClick={visit}
                            >
                                {stats.updates}
                            </Button>
                        ) : (
                            <small title={stats?.updates === undefined ? t("unknown") : undefined}>
                                {failed.includes(id) ? t("unknown") : (stats?.updates ?? "—")}
                            </small>
                        )}
                    </div>
                ))}
                <p className="muted">{busy ? t("checking") : t("partialTotals")}</p>
                <DiskSummary ids={ids} paused={busy} lang={lang} />
                <div className="bar">
                    <h2>{t("history")}</h2>
                    <Button variant="ghost" onClick={showHistory}>
                        {t("fullHistory")}
                    </Button>
                </div>
                {history.length ? (
                    history.map((h) => (
                        <div key={h.id} className="summary-history">
                            <code>{h.command}</code>
                            <small>{new Date(h.time).toLocaleString()}</small>
                        </div>
                    ))
                ) : (
                    <small>{t("emptyHistory")}</small>
                )}
            </div>
        </section>
    );
}
