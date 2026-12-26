import { ChevronRight, CircleCheck, CircleX, Clock3, History } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { diagnostic, historyManager, matchHistory, states } from "@/history";
import { labels } from "@/i18n";
import { type RecordEntry } from "@/operation-types";

import Choice from "./choice";
import { CopyButton } from "./ui/copy-button";
import { DateFilter } from "./ui/date-filter";
import { Input } from "./ui/input";
import { EmptyState } from "./ui/selection";

export function useHistoryFilter(history: RecordEntry[], lang: number) {
    const [text, search] = React.useState("");
    const [date, setDate] = React.useState("");
    const [status, filter] = React.useState(0);
    const [source, setSource] = React.useState("");
    const sources = React.useMemo(
        () => [labels.manager[lang], ...new Set(history.map(historyManager))],
        [history, lang],
    );
    const options = React.useMemo(
        () => [labels.stateLabel[lang], ...states.map((k) => labels[k][lang])],
        [lang],
    );
    const input = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => search(e.currentTarget.value),
        [],
    );
    const changeSource = React.useCallback(
        (i: number) => setSource(i ? sources[i] : ""),
        [sources],
    );
    const active = sources.includes(source) ? source : "";
    if (active !== source) {
        setSource(active);
    }
    const reset = React.useCallback(() => {
        search("");
        setDate("");
        filter(0);
        setSource("");
    }, []);
    const rows = React.useMemo(
        () => matchHistory(history, text, status, date, source),
        [history, text, status, date, source],
    );
    const report = React.useMemo(() => diagnostic(rows), [rows]);
    const support = !!report && (
        <span className="flex items-center gap-1" title={labels.redactedHint[lang]}>
            {labels.redacted[lang]}
            <CopyButton text={report} lang={lang} />
        </span>
    );
    const controls = history.length > 0 && (
        <div className="history-filters">
            <Input
                type="search"
                placeholder={labels.historySearch[lang]}
                aria-label={labels.historySearch[lang]}
                value={text}
                onChange={input}
            />
            <Choice
                label={labels.manager[lang]}
                options={sources}
                value={Math.max(0, sources.indexOf(source))}
                change={changeSource}
            />
            <Choice
                label={labels.stateLabel[lang]}
                options={options}
                value={status}
                change={filter}
            />
            <DateFilter
                value={date}
                lang={lang}
                label={labels.operationTime[lang]}
                change={setDate}
            />
        </div>
    );
    return { rows, controls, support, reset };
}

export function OperationHistory({
    lang,
    loading,
    filtered,
    reset,
    history,
    side,
    entry,
    pick,
}: {
    lang: number;
    loading: boolean;
    filtered: boolean;
    reset: () => void;
    history: RecordEntry[];
    side: boolean;
    entry?: RecordEntry;
    pick: React.MouseEventHandler<HTMLButtonElement>;
}) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    return (
        <>
            {!loading && !history.length && filtered && (
                <EmptyState reset={reset} label={t("resetFilters")}>
                    {t("empty")}
                </EmptyState>
            )}
            {!loading && !history.length && !filtered && (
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
                {typeof entry.duration_ms === "number" && (
                    <>
                        <dt>{t("duration")}</dt>
                        <dd>{(entry.duration_ms / 1000).toLocaleString()} s</dd>
                    </>
                )}
                {typeof entry.exit_code === "number" && (
                    <>
                        <dt>{t("exitCode")}</dt>
                        <dd>{entry.exit_code}</dd>
                    </>
                )}
                <dt>{t("operationTime")}</dt>
                <dd>{new Date(entry.time).toLocaleString(["en", "ru", "uk"][lang])}</dd>
            </dl>
        </>
    );
}
