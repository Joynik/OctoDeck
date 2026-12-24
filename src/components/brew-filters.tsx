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
    installMode?: number;
    setInstallMode: (i: number) => void;
    status: number;
    hideInstalled?: boolean;
    change: (filter: FilterChange) => void;
};
export default function FilterPanel({
    lang,
    packages,
    currentSource,
    group,
    installMode,
    setInstallMode,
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
            install: [
                labels.all[lang],
                labels.hideDependencies[lang],
                labels.explicitInstall[lang],
                labels.dependency[lang],
            ],
            status: [
                labels.all[lang],
                labels.outdated[lang],
                labels.pinned[lang],
                labels.problems[lang],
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
                {installMode !== undefined && (
                    <Choice
                        label={t("installMode")}
                        options={filterChoices.install}
                        value={installMode}
                        change={setInstallMode}
                    />
                )}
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
