import { invoke } from "@tauri-apps/api/core";
import { RefreshCw } from "lucide-react";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";

import { Segments } from "./choice";
import { DateFilter, day } from "./ui/date-filter";
import { EmptyState } from "./ui/selection";

type Entry = { modified: number; name: string; cask: boolean; version: string };
type Report = { rows: Entry[]; incomplete: boolean };
export function ChangeLog({
    lang,
    kind,
    children,
    back,
    badge,
}: {
    lang: number;
    kind: number;
    children: React.ReactNode;
    back?: () => void;
    badge: (p: { cask: boolean }) => React.ReactNode;
}) {
    const t = (key: keyof typeof labels) => labels[key][lang];
    const [loading, setLoading] = useState(true);
    const [report, setReport] = useState<Report>();

    const [range, setRange] = useState(0);
    const period = [1, 3, 7, 0][range];
    const [from, start] = useState(() => day(new Date()));
    const [to, end] = useState(() => day(new Date()));
    const refresh = useCallback(() => {
        setLoading(true);
    }, []);
    useEffect(() => {
        if (!loading) {
            return undefined;
        }
        let active = true;
        void invoke<Report>("receipt_changes")
            .then((data) => {
                if (active) {
                    setReport(data);
                }
                return undefined;
            })
            .catch(() => {
                if (active) {
                    setReport((old) => ({ rows: old?.rows ?? [], incomplete: true }));
                }
            })
            .finally(() => {
                if (active) {
                    setLoading(false);
                }
            });
        return () => {
            active = false;
        };
    }, [loading]);
    const now = new Date();
    const last = period ? day(now) : to;
    now.setDate(now.getDate() - period + 1);
    const first = period ? day(now) : from;
    const invalid = !first || !last || first > last;
    useIssue(
        t("changes"),
        invalid ? t("invalidRange") : report?.incomplete ? t("partialChanges") : "",
    );
    const rows = (report?.rows ?? []).filter((r) => {
        const date = day(new Date(r.modified));
        return !invalid && date >= first && date <= last && (!kind || kind === (r.cask ? 2 : 1));
    });
    const count = new Set(rows.map((r) => String(r.cask) + ":" + r.name)).size;
    const periodLabels = React.useMemo(
        () => [
            labels.today[lang],
            labels.threeDays[lang],
            "7 " + labels.days[lang],
            labels.range[lang],
        ],
        [lang],
    );
    const format = new Intl.DateTimeFormat(["en", "ru", "uk"][lang], {
        dateStyle: "medium",
        timeStyle: "short",
    });
    return (
        <section className="changes">
            <PageHeader
                back={back}
                backLabel={t("back")}
                activity={loading ? t("loading") : ""}
                title={t("changes")}
                count={count}
            >
                <Button
                    variant="ghost"
                    size="icon"
                    title={t("refresh")}
                    aria-label={t("refresh")}
                    disabled={loading}
                    onClick={refresh}
                >
                    <RefreshCw />
                </Button>
            </PageHeader>
            <div className="bar flex-wrap">
                <Segments
                    label={t("period")}
                    value={range}
                    change={setRange}
                    options={periodLabels}
                />
                {!period && (
                    <>
                        <DateFilter
                            lang={lang}
                            label={t("since")}
                            value={from}
                            max={to}
                            change={start}
                        />
                        <DateFilter
                            lang={lang}
                            label={t("until")}
                            value={to}
                            min={from}
                            change={end}
                        />
                    </>
                )}
            </div>
            <p className="text-muted-foreground mb-3">{t("changesHint")}</p>
            {children}

            {!report || invalid ? null : !rows.length ? (
                <EmptyState>{t("empty")}</EmptyState>
            ) : (
                <div className="scroll">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t("name")}</TableHead>
                                <TableHead>{t("version")}</TableHead>
                                <TableHead>{t("operationTime")}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {rows.map((r) => (
                                <TableRow key={JSON.stringify([r.cask, r.name, r.version])}>
                                    <TableCell>
                                        <b>{r.name}</b> {badge(r)}
                                    </TableCell>
                                    <TableCell>{r.version || "—"}</TableCell>
                                    <TableCell>{format.format(r.modified)}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            )}
        </section>
    );
}
