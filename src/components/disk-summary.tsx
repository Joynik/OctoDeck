import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { labels } from "@/i18n";
import { InventoryCache } from "@/inventory-cache";
import { publishIssue } from "@/issues";

import { type Manager, managers } from "./managers";

const brew = ["formula", "cask", "brewCache", "brewLogs"] as const;
type Source = Manager | (typeof brew)[number];
type Usage = { available: boolean; points: [number, number][] };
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
    const biggest = Math.max(1, ...keys.map((k) => usage[k]?.points.at(-1)?.[1] ?? 0));
    if (!keys.length) {
        return null;
    }
    return (
        <div className="disk-summary">
            <h2>{labels.diskUsage[lang]}</h2>
            <p className="muted">{labels.diskScope[lang]}</p>
            {keys.map((k) => {
                const name =
                    k in managers
                        ? managers[k as Manager][0]
                        : labels[k as (typeof brew)[number]][lang];
                const points = usage[k]?.points ?? [];
                const latest = points.at(-1);
                const delta = latest ? latest[1] - points[0][1] : 0;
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
                        <span>{name}</span>
                        <meter aria-label={name} min={0} max={biggest} value={latest?.[1] ?? 0} />
                        <strong>{latest ? size(latest[1]) : "—"}</strong>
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
    );
}
