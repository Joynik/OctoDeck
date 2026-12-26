import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { formatSize } from "@/format-size";
import { labels } from "@/i18n";
import { InventoryCache } from "@/inventory-cache";
import { publishIssue } from "@/issues";

import { type Manager, managers } from "./managers";
import { portionColor, UsageRing } from "./ui/usage-ring";

const brew = ["formula", "cask", "brewCache", "brewLogs"] as const;
const maintenance = ["formula", "brewCache", "brewDownloads", "brewLogs", "screenshots"] as const;
type Source = (typeof maintenance)[number] | Manager | (typeof brew)[number];
type Usage = { older?: number; available: boolean; points: [number, number][] };
const reads = new InventoryCache<Usage>();
export function DiskSummary({
    ids,
    lang,
    paused,
    cleanup = false,
}: {
    ids: Manager[];
    lang: number;
    paused: boolean;
    cleanup?: boolean;
}) {
    const size = React.useCallback((n: number) => formatSize(n, lang), [lang]);
    const keys = React.useMemo(
        () =>
            cleanup
                ? [...maintenance]
                : ids.flatMap<Source>((m) =>
                      m === "brew" ? brew : m === "mas" || m === "bunx" ? [] : [m],
                  ),
        [ids, cleanup],
    );
    const [usage, set] = React.useState<Partial<Record<Source, Usage>>>({});
    React.useEffect(() => {
        let stopped = false;
        let timer: number;
        const request = async (key: Source, refresh: boolean) => {
            try {
                const data = await reads.read(
                    key + String(refresh),
                    () => invoke<Usage>("disk_usage", { key, refresh }),
                    false,
                );
                if (!stopped && data) {
                    set((prev) => ({ ...prev, [key]: data }));
                }
            } catch (error) {
                if (!stopped) {
                    set((prev) => ({
                        ...prev,
                        [key]: { points: [], ...prev[key], available: false },
                    }));
                    publishIssue(labels.diskUsage[lang], String(error));
                }
            }
        };
        const pending = keys.slice();
        const next = async () => {
            const key = pending.shift();
            if (!key || stopped) {
                return;
            }
            await request(key, true);
            if (!stopped && pending.length) {
                timer = window.setTimeout(next, 200);
            }
        };
        void Promise.all(keys.map((k) => request(k, false))).then(() => {
            if (!paused && !stopped) {
                timer = window.setTimeout(next, 600);
            }
            return undefined;
        });
        return () => {
            stopped = true;
            window.clearTimeout(timer);
        };
    }, [keys, paused, lang]);
    if (!keys.length) {
        return null;
    }
    const rows = keys.map((k) => {
        const name =
            k in managers ? managers[k as Manager][0] : labels[k as Exclude<Source, Manager>][lang];
        const points = usage[k]?.points ?? [];
        const latest = points.at(-1);
        return {
            k,
            label: name,
            points,
            amount: latest?.[1] ?? 0,
            latest,
            available: usage[k]?.available !== false,
            delta: latest ? latest[1] - points[0][1] : 0,
        };
    });
    if (cleanup) {
        return (
            <details className="my-3">
                <summary>{labels.diskUsage[lang]}</summary>
                <dl className="facts">
                    {rows.map(({ k, label, latest }) => {
                        const amount = k === "formula" ? usage.formula?.older : latest?.[1];
                        return (
                            <React.Fragment key={k}>
                                <dt>{k === "formula" ? labels.olderVersions[lang] : label}</dt>
                                <dd
                                    title={
                                        latest
                                            ? new Date(latest[0] * 1000).toLocaleString(
                                                  ["en", "ru", "uk"][lang],
                                              )
                                            : "—"
                                    }
                                >
                                    {amount === undefined || usage[k]?.available === false
                                        ? "—"
                                        : size(amount)}
                                </dd>
                            </React.Fragment>
                        );
                    })}
                </dl>
                <small>{labels.cleanupScope[lang]}</small>
            </details>
        );
    }
    const parts = rows
        .filter((r) => r.latest && r.available)
        .toSorted((a, b) => b.amount - a.amount);
    return (
        <div className="disk-summary">
            <h2>{labels.diskUsage[lang]}</h2>
            <div className="disk-breakdown">
                <UsageRing parts={parts} format={size} caption={labels.measured[lang]} />
                <div className="disk-legend">
                    {rows.map((row) => {
                        const { k, label, latest, delta } = row;
                        return (
                            <div
                                key={k}
                                className="disk-row"
                                title={
                                    latest
                                        ? new Date(latest[0] * 1000).toLocaleString(
                                              ["en", "ru", "uk"][lang],
                                          )
                                        : labels.unknown[lang]
                                }
                            >
                                <svg viewBox="0 0 10 10" aria-hidden="true">
                                    <circle
                                        cx="5"
                                        cy="5"
                                        r="4"
                                        fill={
                                            latest && row.available
                                                ? portionColor(parts.indexOf(row))
                                                : "var(--line)"
                                        }
                                    />
                                </svg>
                                <span>{label}</span>

                                <strong>{latest ? size(row.amount) : "—"}</strong>
                                <small>
                                    {usage[k]?.available === false && latest
                                        ? labels.lastMeasured[lang] +
                                          " · " +
                                          new Date(latest[0] * 1000).toLocaleDateString(
                                              ["en", "ru", "uk"][lang],
                                          )
                                        : delta
                                          ? (delta > 0 ? "+" : "−") + size(Math.abs(delta))
                                          : ""}
                                </small>
                            </div>
                        );
                    })}
                </div>
            </div>
            {usage.formula?.available && !!usage.formula.older && keys.includes("formula") && (
                <p>
                    {labels.olderVersions[lang]} · {size(usage.formula.older)}
                </p>
            )}
            <small>{labels.diskScope[lang]}</small>
        </div>
    );
}
