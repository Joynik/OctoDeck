import { useCallback, useLayoutEffect, useRef, useState } from "react";
export function useBrewNavigation() {
    const [kind, setKind] = useState(0);
    const [page, setPage] = useState(0);
    const [selected, select] = useState("");
    const [query, setQuery] = useState("");
    const [tab, setTab] = useState(0);
    const [source, setSource] = useState("");
    const [groupFavorites, setGroupFavorites] = useState(false);
    const [group, setGroup] = useState(0);
    const [status, setStatus] = useState(0);
    const [panel, openPanel] = useState(0);
    const [period, setPeriod] = useState(0);
    const [sort, setSort] = useState(0);
    const [recentPeriod, setRecentPeriod] = useState(0);
    const [filterOpen, setFilterOpen] = useState(false);
    const [hideInstalled, setHideInstalled] = useState(false);
    const state = {
        kind,
        page,
        selected,
        query,
        source,
        groupFavorites,
        group,
        status,
        panel,
        period,
        sort,
        recentPeriod,
        filterOpen,
        hideInstalled,
    };
    const tabs = useRef(new Map<number, typeof state>());
    useLayoutEffect(() => {
        tabs.current.set(tab, state);
    });
    const [trail, setTrail] = useState<
        { tab: number; state: typeof state; tag: number; mode: number }[]
    >([]);
    const apply = useCallback((next: number, saved?: typeof state) => {
        setTab(next);
        setKind(saved?.kind ?? (next === 13 ? 2 : 0));
        setPage(saved?.page ?? 0);
        select(saved?.selected ?? "");
        setQuery(saved?.query ?? "");
        setSource(saved?.source ?? "");
        setGroupFavorites(saved?.groupFavorites ?? false);
        setGroup(saved?.group ?? 0);
        setStatus(saved?.status ?? 0);
        openPanel(saved?.panel ?? 0);
        setPeriod(saved?.period ?? 0);
        setSort(saved?.sort ?? 0);
        setRecentPeriod(saved?.recentPeriod ?? 0);
        setFilterOpen(saved?.filterOpen ?? false);
        setHideInstalled(saved?.hideInstalled ?? false);
    }, []);
    const restore = useCallback(
        (next: number, reset = false) => {
            setTrail([]);
            apply(next, reset ? undefined : tabs.current.get(next));
        },
        [apply],
    );
    const descend = useCallback(
        (next: number, tag = 0, mode = 0) => {
            const prior = tabs.current.get(tab);
            if (prior) {
                setTrail((history) => [...history.slice(-31), { tab, state: prior, tag, mode }]);
            }
            apply(next, next === 0 ? undefined : tabs.current.get(next));
        },
        [apply, tab],
    );
    const ascend = useCallback(() => {
        const prior = trail.at(-1);
        if (prior) {
            setTrail(trail.slice(0, -1));
            apply(prior.tab, prior.state);
        }
        return prior;
    }, [trail, apply]);
    return {
        descend,
        ascend,
        nested: trail.length > 0,
        kind,
        setKind,
        page,
        setPage,
        selected,
        select,
        query,
        setQuery,
        source,
        setSource,
        groupFavorites,
        setGroupFavorites,
        group,
        setGroup,
        status,
        setStatus,
        panel,
        openPanel,
        period,
        setPeriod,
        sort,
        setSort,
        recentPeriod,
        setRecentPeriod,
        filterOpen,
        setFilterOpen,
        hideInstalled,
        setHideInstalled,
        tab,
        restore,
    };
}
