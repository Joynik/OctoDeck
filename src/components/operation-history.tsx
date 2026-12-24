import { ChevronRight, CircleCheck, CircleX, Clock3, History } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { labels } from "@/i18n";
import { type RecordEntry } from "@/operation-types";

export function OperationHistory({
    lang,
    loading,
    history,
    side,
    entry,
    pick,
}: {
    lang: number;
    loading: boolean;
    history: RecordEntry[];
    side: boolean;
    entry?: RecordEntry;
    pick: React.MouseEventHandler<HTMLButtonElement>;
}) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    return (
        <>
            {!loading && !history.length && (
                <div className="no-history">
                    <History />
                    <h3>{t("emptyHistory")}</h3>
                    {!side && <p>{t("historyHint")}</p>}
                </div>
            )}
            {history.map((h) => {
                const Icon =
                    h.state === "done" ? CircleCheck : h.state === "failed" ? CircleX : Clock3;
                return (
                    <Button
                        key={h.id}
                        variant="ghost"
                        className="data-row"
                        onClick={pick}
                        value={h.id}
                        aria-pressed={entry === h}
                    >
                        <Icon
                            className={
                                h.state === "done"
                                    ? "good"
                                    : h.state === "failed"
                                      ? "danger"
                                      : "caution"
                            }
                        />
                        <span className="row-copy">
                            <b>{h.command}</b>
                            <small>
                                {new Date(h.time).toLocaleString(["en", "ru", "uk"][lang])}
                            </small>
                        </span>
                        {t(h.state)}
                        <ChevronRight />
                    </Button>
                );
            })}
        </>
    );
}
export function HistoryInfo({ lang, entry }: { lang: number; entry: RecordEntry }) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    return (
        <>
            <h2>
                <History />
                {t("history")}
            </h2>
            <pre>{entry.command}</pre>
            <dl>
                <dt>{t("stateLabel")}</dt>
                <dd>{t(entry.state)}</dd>
                <dt>{t("operationTime")}</dt>
                <dd>{new Date(entry.time).toLocaleString(["en", "ru", "uk"][lang])}</dd>
            </dl>
        </>
    );
}
