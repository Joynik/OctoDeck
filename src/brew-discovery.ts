import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState } from "react";

import { velocity } from "./velocity";
export function useDiscovery(tab: number, windowDays: number, growth: boolean) {
    const compare = tab === 12 && growth && windowDays !== 365;
    const days = tab === 13 ? 0 : windowDays;
    const [feedRevision, reloadFeed] = useState(0);
    const [recentStats, setRecentStats] = useState<{
        revision: number;
        windowDays: number;
        counts: Record<string, string>;
    }>();
    useEffect(() => {
        if (tab !== 13) {
            return undefined;
        }
        let active = true;
        void invoke<Record<string, string>>("discovery", { days: windowDays, cask: true })
            .then(
                (counts) =>
                    active && setRecentStats({ revision: feedRevision, windowDays, counts }),
            )
            .catch(() => false);
        return () => {
            active = false;
        };
    }, [tab, feedRevision, windowDays]);
    const feedId =
        tab === 12 || tab === 13 ? [tab, windowDays, feedRevision, compare].join(":") : "";
    const [response, receive] = useState<{ id: string; data?: Record<string, string> }>();
    const feed = useMemo(
        () => (feedId === response?.id && response.data ? response.data : {}),
        [feedId, response],
    );
    const feedState = !feedId
        ? ""
        : response?.id !== feedId
          ? "loading"
          : response.data
            ? ""
            : "error";
    useEffect(() => {
        if (!feedId) {
            return undefined;
        }
        let active = true;
        const fetchFeed = async (cask: boolean) => {
            const since =
                days === 0 ? new Date(Date.now() - windowDays * 86400000).toISOString() : null;
            const load = (duration: number) =>
                invoke<Record<string, string>>("discovery", { days: duration, cask, since });
            const span = days === 30 ? 90 : 365;
            const values = compare
                ? velocity(await load(days), await load(span), days, span)
                : await load(days);
            return Object.entries(values).map(
                ([id, value]) => [String(cask) + ":" + id, value] as const,
            );
        };
        void Promise.all(days ? [fetchFeed(false), fetchFeed(true)] : [fetchFeed(true)])
            .then((parts) => Object.fromEntries(parts.flat()))
            .then((data) => active && receive({ id: feedId, data }))
            .catch(() => active && receive({ id: feedId }));
        return () => {
            active = false;
        };
    }, [feedId, days, windowDays, compare]);

    const installs =
        recentStats?.revision === feedRevision && recentStats.windowDays === windowDays
            ? recentStats.counts
            : undefined;
    return { feed, feedState, reloadFeed, installs };
}
