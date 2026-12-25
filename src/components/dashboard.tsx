import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import type { Package } from "@/brew-package";
import { PageHeader } from "@/components/ui/page-header";
import { applyPins, cachedInventory, type Inventory, readInventory } from "@/global-inventory";
import { labels } from "@/i18n";
import type { Activity, RecordEntry } from "@/operation-types";
import { saved } from "@/preferences";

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
    type View,
} from "./managers";
import { Button } from "./ui/button";

type Summary = { installed: number; pinned: number; updates?: number };
const Remote = React.lazy(() => import("./remote"));
const PackageLibrary = React.lazy(() => import("./package-library"));
type Props = {
    submit: import("./operation-queue").Submit;
    refresh: import("@/restore").Refresh;
    lang: number;
    enabled: Group[];
    status: ManagerStatus;
    stale: boolean;
    installed: Package[];
    lastCheck: number;
    hidden: string[];
    openBrew: (destination: "clean" | "diagnostics" | "problems" | "pinned") => void;
    updateCount: number;
    original: boolean;
    choose: (m: Manager, v: View) => void;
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

export default function Dashboard({
    lang,
    enabled,
    status,
    installed,
    stale,
    updateCount,
    lastCheck,
    hidden,
    openBrew,
    submit,
    refresh,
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
    const [metric, selectMetric] = React.useState<keyof Summary>();
    const toggleMetric = React.useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
        const name = e.currentTarget.value as keyof Summary;
        selectMetric((prev) => (prev === name ? undefined : name));
    }, []);
    const visit = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const id = e.currentTarget.value as Manager;
            const destination = e.currentTarget.dataset.view;
            if (destination === "pinned" && id === "brew") {
                openBrew("pinned");
            } else {
                choose(
                    id,
                    destination === "updates" || destination === "pinned"
                        ? destination
                        : "installed",
                );
            }
        },
        [choose, openBrew],
    );
    const handleTool = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) =>
            openBrew(e.currentTarget.value as Parameters<Props["openBrew"]>[0]),
        [openBrew],
    );
    const [library, display] = React.useState(false);
    const toggleLibrary = React.useCallback(() => display((prev) => !prev), []);
    const hasBrew = ids.includes("brew");
    const issues = React.useMemo(() => installed.filter((p) => p.lifecycle).length, [installed]);
    const [remote, showRemote] = React.useState(false);
    const toggleRemote = React.useCallback(() => showRemote((v) => !v), []);
    if (remote) {
        return <Remote lang={lang} back={toggleRemote} submit={submit} />;
    }
    if (library) {
        return (
            <PackageLibrary
                lang={lang}
                ids={ids}
                installed={stale ? null : installed}
                python={python}
                submit={submit}
                refresh={refresh}
                busy={busy}
                back={toggleLibrary}
            />
        );
    }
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
                <PageHeader title={t("dashboard")}>
                    <Button variant="ghost" size="sm" onClick={toggleRemote}>
                        {t("remote")}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={toggleLibrary}>
                        {t("snapshots")}
                    </Button>
                    {hasBrew &&
                        (["diagnostics", "clean"] as const)
                            .filter((k) => !hidden.includes(k))
                            .map((k) => (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    key={k}
                                    value={k}
                                    onClick={handleTool}
                                >
                                    {t(k)}
                                </Button>
                            ))}
                </PageHeader>
                <div className="summary-totals">
                    {(["installed", "updates", "pinned"] as const).map((k) => (
                        <Button
                            key={k}
                            variant="ghost"
                            aria-pressed={metric === k}
                            onClick={toggleMetric}
                            value={k}
                        >
                            <small>{t(k)}</small>
                            <strong>{sum(k)}</strong>
                        </Button>
                    ))}
                    {hasBrew && (
                        <Button
                            variant="ghost"
                            size="sm"
                            value="problems"
                            title={"Homebrew · " + t("problems")}
                            onClick={handleTool}
                        >
                            {t("problems")} · Homebrew <strong>{lastCheck ? issues : "—"}</strong>
                        </Button>
                    )}
                </div>
                <div className="ecosystem-grid">
                    {metric
                        ? rows
                              .filter((r) => r.stats?.[metric] !== undefined)
                              .map(({ id, stats }) => (
                                  <div key={id} className="ecosystem-stats">
                                      <Button
                                          variant="ghost"
                                          value={id}
                                          data-view={metric}
                                          onClick={visit}
                                      >
                                          <ManagerIcon manager={id} original={original} />
                                          <span>{managers[id][0]}</span>
                                          <strong>{stats?.[metric]}</strong>
                                      </Button>
                                  </div>
                              ))
                        : ecosystems(enabled).map((group) => {
                              const members = ecosystemMembers(group, enabled, status);
                              const selected = rows.filter((row) => members.includes(row.id));
                              const name = ecosystemName(group);
                              const first = selected.find((r) => r.stats?.updates);

                              const detail = selected
                                  .map(
                                      ({ id, stats }) =>
                                          managers[id][0] +
                                          " · " +
                                          (failed.includes(id)
                                              ? t("unknown")
                                              : (stats?.installed ?? "—")),
                                  )
                                  .join(", ");
                              return (
                                  <div className="ecosystem-stats" key={group}>
                                      <Button
                                          variant="ghost"
                                          title={
                                              group === "brew" && lastCheck
                                                  ? detail +
                                                    " · " +
                                                    new Date(lastCheck).toLocaleString()
                                                  : detail
                                          }
                                          value={members[0]}
                                          onClick={visit}
                                      >
                                          <ManagerIcon manager={group} original={original} />
                                          <span>{name}</span>
                                          <strong>{sum("installed", selected)}</strong>
                                      </Button>
                                      {first ? (
                                          <Button
                                              variant="secondary"
                                              size="sm"
                                              title={name + " · " + t("updates")}
                                              value={first.id}
                                              data-view="updates"
                                              onClick={visit}
                                          >
                                              ↑ {sum("updates", selected)}
                                          </Button>
                                      ) : (
                                          <small title={t("updates")}>
                                              {sum("updates", selected)}
                                          </small>
                                      )}
                                  </div>
                              );
                          })}
                </div>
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
