import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState } from "react";
export function useDiscovery(tab: number, windowDays: number) {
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
    const feedId = tab === 12 || tab === 13 ? [tab, windowDays, feedRevision].join(":") : "";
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
            const values = await invoke<Record<string, string>>("discovery", { days, cask, since });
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
    }, [feedId, days, windowDays]);

    const installs =
        recentStats?.revision === feedRevision && recentStats.windowDays === windowDays
            ? recentStats.counts
            : undefined;
    return { feed, feedState, reloadFeed, installs };
}
