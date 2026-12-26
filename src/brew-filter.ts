import { useMemo } from "react";

import { feedKey, key, type Package } from "./brew-package";
import { categories, membership } from "./catalog";
import { useTagFilter } from "./components/tag-filter";
import { preferInstalled, rankedPackages } from "./package-search";
import { installationMatches, problem } from "./package-status";
type Filter = {
    globalPage: boolean;
    changes: boolean;
    news: boolean;
    tab: number;
    installed: Package[];
    updates: Package[];
    packages: Package[];
    favorites: string[];
    feed: Record<string, string>;
    browsing: boolean;
    currentSource: string;
    group: number;
    installMode: number;
    status: number;
    exclusions: Set<string>;
    hideInstalled: boolean;
    kind: number;
    query: string;
    sort: number;
    groupFavorites: boolean;
    metadata: Parameters<typeof membership>[0];
};
export function useBrewFilter({
    globalPage,
    changes,
    news,
    tab,
    installed,
    updates,
    packages,
    favorites,
    feed,
    browsing,
    currentSource,
    group,
    installMode,
    status,
    exclusions,
    hideInstalled,
    kind,
    query,
    sort,
    groupFavorites,
    metadata,
}: Filter) {
    const tagFilter = useTagFilter(String(tab));
    const { ids } = tagFilter;
    const term = query.trim().toLowerCase();
    const grouped = tab === 11 || (tab === 10 && groupFavorites);
    const overview = grouped && !group && (!term || tab === 10);

    const starred = useMemo(() => new Set(favorites), [favorites]);
    const catalogRows = useMemo(() => preferInstalled(packages), [packages]);
    const needGroups = !globalPage && (overview || !!group);
    const memberships = useMemo(
        () =>
            needGroups
                ? new Map(packages.map((p) => [key(p), membership(metadata, p)]))
                : new Map<string, number[]>(),
        [packages, metadata, needGroups],
    );

    const filtered = useMemo(() => {
        const scope =
            globalPage || changes || news
                ? []
                : tab === 0
                  ? installed
                  : tab === 1
                    ? updates
                    : tab === 10
                      ? packages.filter((p) => starred.has(key(p)))
                      : tab >= 12
                        ? catalogRows.filter(
                              (p) =>
                                  Object.hasOwn(feed, feedKey(p)) &&
                                  p.tap === (p.cask ? "homebrew/cask" : "homebrew/core"),
                          )
                        : browsing
                          ? catalogRows
                          : [];

        const matches = scope.filter(
            (p) =>
                (!ids || ids.has("brew:" + key(p))) &&
                (tab !== 0 || installationMatches(p, installMode)) &&
                (!currentSource || p.tap === currentSource) &&
                (!group || memberships.get(key(p))?.includes(group)) &&
                (!status ||
                    [
                        false,
                        p.outdated || p.possible_update,
                        p.pinned,
                        problem(p),
                        exclusions.has(key(p)),
                    ][status]) &&
                (tab === 10 || !browsing || !hideInstalled || !p.current) &&
                (!kind || kind === (p.cask ? 2 : 1)),
        );

        const order = (a: Package, b: Package) => {
            const prior = term ? Number(!!b.current) - Number(!!a.current) : 0;
            if (sort === 1 || sort === 2) {
                return (sort === 1 ? 1 : -1) * a.name.localeCompare(b.name) || prior;
            }
            if (tab === 12) {
                return Number(feed[feedKey(b)]) - Number(feed[feedKey(a)]);
            }
            if (tab === 13) {
                return feed[feedKey(b)].localeCompare(feed[feedKey(a)]);
            }
            return prior;
        };
        return rankedPackages(matches, term, false, term || sort || tab >= 12 ? order : undefined);
    }, [
        globalPage,
        changes,
        news,
        tab,
        installed,
        updates,
        packages,
        catalogRows,
        starred,
        feed,
        browsing,
        currentSource,
        group,
        memberships,
        installMode,
        status,
        exclusions,
        hideInstalled,
        kind,
        term,
        ids,
        sort,
    ]);
    const totals = useMemo(() => {
        const counts = categories.map(() => 0);
        if (overview) {
            for (const pkg of filtered) {
                for (const index of memberships.get(key(pkg)) ?? []) {
                    counts[index] += 1;
                }
            }
        }
        return counts;
    }, [overview, filtered, memberships]);

    return { tagFilter, filtered, grouped, overview, totals, catalogCount: catalogRows.length };
}
