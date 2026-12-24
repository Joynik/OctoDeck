import { ChevronRight, CircleCheck, CircleX, Clock3, History } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { diagnostic, matchHistory, states } from "@/history";
import { labels } from "@/i18n";
import { type RecordEntry } from "@/operation-types";

import Choice from "./choice";
import { CopyButton } from "./ui/copy-button";
import { Input } from "./ui/input";

export function useHistoryFilter(history: RecordEntry[], lang: number) {
    const [text, search] = React.useState("");
    const [date, setDate] = React.useState("");
    const [status, filter] = React.useState(0);
    const [source, setSource] = React.useState("");
    const sources = React.useMemo(
        () => [labels.manager[lang], ...new Set(history.map((r) => r.command.split(" ")[0]))],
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
    const changeDate = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => setDate(e.currentTarget.value),
        [],
    );
    const changeSource = React.useCallback(
        (i: number) => setSource(i ? sources[i] : ""),
        [sources],
    );
    const rows = React.useMemo(
        () => matchHistory(history, text, status, date, source),
        [history, text, status, date, source],
    );
    const report = React.useMemo(() => diagnostic(rows), [rows]);
    const controls = history.length > 0 && (
        <div className="batch flex-wrap">
            {!!report && (
                <span className="flex items-center gap-1" title={labels.redactedHint[lang]}>
                    {labels.redacted[lang]}
                    <CopyButton text={report} lang={lang} />
                </span>
            )}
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
            <Input
                type="date"
                aria-label={labels.operationTime[lang]}
                value={date}
                onChange={changeDate}
            />
        </div>
    );
    return { rows, controls };
}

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
