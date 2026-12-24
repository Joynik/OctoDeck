import { invoke } from "@tauri-apps/api/core";
import { RefreshCw } from "lucide-react";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

type Entry = { modified: number; name: string; cask: boolean; version: string };
type Report = { rows: Entry[]; incomplete: boolean };
function day(date: Date) {
    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
    ].join("-");
}
export function ChangeLog({
    lang,
    kind,
    children,
    badge,
}: {
    lang: number;
    kind: number;
    children: React.ReactNode;
    badge: (p: { cask: boolean }) => React.ReactNode;
}) {
    const t = (key: keyof typeof labels) => labels[key][lang];
    const [report, setReport] = useState<Report>();

    const [period, setPeriod] = useState(1);
    const [from, start] = useState(() => day(new Date()));
    const [to, end] = useState(() => day(new Date()));
    const refresh = useCallback(() => {
        setReport(undefined);
    }, []);
    useEffect(() => {
        if (report) {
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
                    setReport({ rows: [], incomplete: true });
                }
            });
        return () => {
            active = false;
        };
    }, [report]);
    const choose = useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => setPeriod(+event.currentTarget.value),
        [],
    );
    const changeStart = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => start(e.target.value),
        [],
    );
    const changeEnd = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => end(e.target.value),
        [],
    );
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
    const format = new Intl.DateTimeFormat(["en", "ru", "uk"][lang], {
        dateStyle: "medium",
        timeStyle: "short",
    });
    return (
        <section className="changes">
            <PageHeader title={t("changes")} count={count}>
                <Button
                    variant="ghost"
                    size="icon"
                    title={t("refresh")}
                    aria-label={t("refresh")}
                    disabled={!report}
                    onClick={refresh}
                >
                    <RefreshCw className={!report ? "animate-spin" : ""} />
                </Button>
            </PageHeader>
            <div className="bar flex-wrap">
                <fieldset className="tabs package-kinds" aria-label={t("period")}>
                    {[1, 3, 7, 0].map((n, i) => (
                        <Button
                            key={n}
                            value={n}
                            variant="ghost"
                            aria-pressed={period === n}
                            onClick={choose}
                        >
                            {[t("today"), t("threeDays"), "7 " + t("days"), t("range")][i]}
                        </Button>
                    ))}
                </fieldset>
                {!period && (
                    <>
                        <label>
                            {t("since")}{" "}
                            <Input type="date" value={from} max={to} onChange={changeStart} />
                        </label>
                        <label>
                            {t("until")}{" "}
                            <Input type="date" min={from} value={to} onChange={changeEnd} />
                        </label>
                    </>
                )}
            </div>
            <p className="text-muted-foreground text-sm mb-3">{t("changesHint")}</p>
            {children}

            {!report ? (
                <output>{t("loading")}</output>
            ) : invalid ? null : !rows.length ? (
                <p>{t("empty")}</p>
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
