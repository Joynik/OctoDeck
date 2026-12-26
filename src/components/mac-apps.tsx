import { invoke } from "@tauri-apps/api/core";
import { RefreshCw, Search } from "lucide-react";
import * as React from "react";

import type { Package } from "@/brew-package";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";
import { rankedPackages } from "@/package-search";

import Choice from "./choice";
import { InventoryBody, InventoryScroll } from "./inventory-list";
import { Reference } from "./package-reference";
import { Side, type SideProps } from "./side";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { PageHeader } from "./ui/page-header";
import { Table, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

type App = {
    name: string;
    bundle: string;
    version: string;
    path: string;
    receipt: boolean;
    architecture: "arm64" | "intel" | "universal" | "unknown";
};
export default function MacApps({
    lang,
    installed,
    adopt,
    side,
    drag,
    reveal,
}: SideProps & { lang: number; installed: Package[]; adopt?: (path: string) => void }) {
    const [apps, set] = React.useState<App[]>([]);
    const [query, search] = React.useState("");
    const [filter, choose] = React.useState(0);
    const [selected, select] = React.useState("");
    const [error, fail] = React.useState("");
    const [loading, wait] = React.useState(true);
    const t = (k: keyof typeof labels) => labels[k][lang];
    useIssue("macOS", error);
    React.useEffect(() => {
        if (!loading) {
            return undefined;
        }
        let active = true;
        void invoke<App[]>("mac_apps")
            .then((data) => active && set(data))
            .catch((e: unknown) => active && fail(String(e)))
            .finally(() => active && wait(false));
        return () => {
            active = false;
        };
    }, [loading]);
    const refresh = React.useCallback(() => {
        wait(true);
        fail("");
    }, []);
    const edit = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => search(e.currentTarget.value),
        [],
    );
    const pick = React.useCallback(
        (e: React.MouseEvent<HTMLTableRowElement> | React.KeyboardEvent<HTMLTableRowElement>) => {
            if ("key" in e && e.key !== "Enter" && e.key !== " ") {
                return;
            }
            e.preventDefault();
            select(e.currentTarget.dataset.id ?? "");
            reveal();
        },
        [reveal],
    );
    const brew = React.useMemo(
        () => new Set(installed.filter((p) => p.cask).map((p) => p.path)),
        [installed],
    );
    const duplicates = React.useMemo(() => {
        const seen = new Set<string>(),
            result = new Set<string>();
        for (const app of apps) {
            if (app.bundle && seen.has(app.bundle)) {
                result.add(app.bundle);
            }
            seen.add(app.bundle);
        }
        return result;
    }, [apps]);
    const options = React.useMemo(
        () => [
            labels.all[lang],
            labels.intel[lang],
            labels.duplicates[lang],
            "Universal",
            "arm64",
            labels.unknown[lang],
        ],
        [lang],
    );
    const rows = React.useMemo(() => {
        const term = query.toLowerCase().trim();
        return rankedPackages(
            apps.filter(
                (a) =>
                    !filter ||
                    (filter === 2
                        ? duplicates.has(a.bundle)
                        : a.architecture ===
                          ["", "intel", "", "universal", "arm64", "unknown"][filter]),
            ),
            term,
        );
    }, [apps, filter, duplicates, query]);
    const app = rows.find((a) => a.path === selected) ?? rows[0];
    const adoptSelected = React.useCallback(() => {
        if (app) {
            adopt?.(app.path);
        }
    }, [adopt, app]);
    const source = (a: App) =>
        brew.has(a.path)
            ? "Homebrew"
            : a.receipt
              ? "Mac App Store"
              : a.path.startsWith("/System/")
                ? "macOS"
                : t("unknown");
    const architecture = (a: App) =>
        a.architecture === "universal"
            ? "arm64 + Intel"
            : a.architecture === "arm64"
              ? "arm64"
              : t(a.architecture);
    return (
        <>
            <section className="global-packages">
                <PageHeader
                    activity={loading ? t("loading") : ""}
                    title={t("macApps")}
                    count={rows.length}
                >
                    <Button
                        variant="ghost"
                        size="icon"
                        title={t("refresh")}
                        disabled={loading}
                        onClick={refresh}
                    >
                        <RefreshCw />
                    </Button>
                </PageHeader>
                <div className="bar">
                    <div className="search">
                        <Search />
                        <Input
                            type="search"
                            placeholder={t("search")}
                            aria-label={t("search")}
                            value={query}
                            onChange={edit}
                        />
                    </div>
                    <Choice
                        label={t("architecture")}
                        options={options}
                        value={filter}
                        change={choose}
                    />
                </div>
                {!rows.length && !loading && <p>{t("empty")}</p>}
                <InventoryScroll ready={!!rows.length} route="macApps" filter={filter + query}>
                    <Table className="inventory">
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t("name")}</TableHead>
                                <TableHead>{t("version")}</TableHead>
                                <TableHead>{t("architecture")}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <InventoryBody items={rows}>
                            {(a) => (
                                <TableRow
                                    key={a.path}
                                    tabIndex={0}
                                    data-id={a.path}
                                    data-state={a === app ? "selected" : undefined}
                                    onClick={pick}
                                    onKeyDown={pick}
                                >
                                    <TableCell>
                                        <div className="pkg">
                                            <div className="identity">
                                                <b>{a.name}</b>
                                                <small>
                                                    {source(a)}{" "}
                                                    {duplicates.has(a.bundle) &&
                                                        " · " + t("duplicates")}
                                                </small>
                                            </div>
                                        </div>
                                    </TableCell>
                                    <TableCell>{a.version || "—"}</TableCell>
                                    <TableCell>
                                        <span
                                            title={t("architecture") + " · " + architecture(a)}
                                            className={
                                                a.architecture === "intel"
                                                    ? "tag pinned"
                                                    : undefined
                                            }
                                        >
                                            {architecture(a)}
                                        </span>
                                    </TableCell>
                                </TableRow>
                            )}
                        </InventoryBody>
                    </Table>
                </InventoryScroll>
            </section>
            {side && (
                <Side label={t("details")} drag={drag}>
                    {app && (
                        <>
                            <h2>{app.name}</h2>
                            <p>{app.bundle}</p>
                            {adopt && !brew.has(app.path) && !app.path.startsWith("/System/") && (
                                <Button onClick={adoptSelected}>{t("adopt")}</Button>
                            )}
                            <p>
                                {architecture(app)} · {source(app)}
                            </p>
                            <Reference lang={lang} title={t("location")} text={app.path} />
                        </>
                    )}
                </Side>
            )}
        </>
    );
}
