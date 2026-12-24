import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { labels } from "@/i18n";
import { InventoryCache } from "@/inventory-cache";
import { publishIssue } from "@/issues";

import { type Manager, managers } from "./managers";
import { Trend } from "./ui/trend";
import { portionColor, UsageRing } from "./ui/usage-ring";

const brew = ["formula", "cask", "brewCache", "brewLogs"] as const;
type Source = Manager | (typeof brew)[number];
type Usage = { older?: number; available: boolean; points: [number, number][] };
const reads = new InventoryCache<Usage>();
function size(bytes: number) {
    const unit = Math.max(0, Math.min(4, Math.floor(Math.log2(bytes || 1) / 10)));
    return (
        (bytes / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: 1 }) +
        " " +
        ["B", "KiB", "MiB", "GiB", "TiB"][unit]
    );
}
export function DiskSummary({
    ids,
    lang,
    paused,
}: {
    ids: Manager[];
    lang: number;
    paused: boolean;
}) {
    const keys = React.useMemo(
        () =>
            ids.flatMap<Source>((m) =>
                m === "brew" ? brew : m === "mas" || m === "bunx" ? [] : [m],
            ),
        [ids],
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
            k in managers ? managers[k as Manager][0] : labels[k as (typeof brew)[number]][lang];
        const points = usage[k]?.points ?? [];
        const latest = points.at(-1);
        return {
            k,
            label: name,
            points,
            amount: latest?.[1] ?? 0,
            latest,
            delta: latest ? latest[1] - points[0][1] : 0,
        };
    });
    const parts = rows.filter((r) => r.latest).toSorted((a, b) => b.amount - a.amount);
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
                                        ? new Date(latest[0] * 1000).toLocaleString()
                                        : labels.unknown[lang]
                                }
                            >
                                <svg viewBox="0 0 10 10" aria-hidden="true">
                                    <circle
                                        cx="5"
                                        cy="5"
                                        r="4"
                                        fill={
                                            latest
                                                ? portionColor(parts.indexOf(row))
                                                : "var(--line)"
                                        }
                                    />
                                </svg>
                                <span>{label}</span>
                                <Trend points={row.points} />
                                <strong>{latest ? size(row.amount) : "—"}</strong>
                                <small>
                                    {usage[k]?.available === false && latest
                                        ? labels.unknown[lang]
                                        : delta
                                          ? (delta > 0 ? "+" : "−") + size(Math.abs(delta))
                                          : ""}
                                </small>
                            </div>
                        );
                    })}
                </div>
            </div>
            {!!usage.formula?.older && keys.includes("formula") && (
                <p>
                    {labels.olderVersions[lang]} · {size(usage.formula.older)}
                </p>
            )}
            <small>{labels.diskScope[lang]}</small>
        </div>
    );
}
