import * as React from "react";
import { useCallback, useMemo } from "react";

import type { Package } from "@/brew-package";
import { categories } from "@/catalog";
import { labels } from "@/i18n";

import Choice from "./choice";
import { Checkbox } from "./ui/checkbox";
export type FilterChange =
    { source: string } | { status: number } | { group: number } | { hideInstalled: boolean };
type Props = {
    lang: number;
    packages: Package[];
    currentSource: string;
    group: number;
    status: number;
    hideInstalled?: boolean;
    change: (filter: FilterChange) => void;
};
export default function FilterPanel({
    lang,
    packages,
    currentSource,
    group,
    status,
    hideInstalled,
    change,
}: Props) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const sources = useMemo(
        () => ["", ...Array.from(new Set(packages.map((p) => p.tap).filter(Boolean))).toSorted()],
        [packages],
    );
    const filterChoices = useMemo(
        () => ({
            status: [
                labels.all[lang],
                labels.outdated[lang],
                labels.pinned[lang],
                labels.dependency[lang],
                labels.excluded[lang],
            ],
            categories: categories.map((k) => labels[k][lang]),
            sources: sources.map((name) => name || labels.source[lang]),
        }),
        [lang, sources],
    );

    const changeSource = useCallback(
        (i: number) => change({ source: sources[i] ?? "" }),
        [change, sources],
    );
    const changeStatus = useCallback((i: number) => change({ status: i }), [change]);
    const changeGroup = useCallback((i: number) => change({ group: i }), [change]);
    const toggleInstalled = useCallback(
        (checked: boolean | "indeterminate") => change({ hideInstalled: checked === true }),
        [change],
    );
    return (
        <>
            <div className="batch filters">
                <Choice
                    label={t("source")}
                    options={filterChoices.sources}
                    value={sources.indexOf(currentSource)}
                    change={changeSource}
                />
                <Choice
                    label={t("category")}
                    options={filterChoices.categories}
                    value={group}
                    change={changeGroup}
                />
                <Choice
                    label={t("filters")}
                    options={filterChoices.status}
                    value={status}
                    change={changeStatus}
                />
            </div>
            {hideInstalled !== undefined && (
                <label className="flex items-center gap-2 mb-3">
                    <Checkbox checked={hideInstalled} onCheckedChange={toggleInstalled} />
                    {t("hideInstalled")}
                </label>
            )}
        </>
    );
}
