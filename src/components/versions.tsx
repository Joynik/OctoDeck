import { invoke } from "@tauri-apps/api/core";
import { Dialog } from "radix-ui";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import type { Package } from "@/brew-package";
import { labels, message } from "@/i18n";
import { useIssue } from "@/issues";
import { otherName, sourceOptions } from "@/source-options";

import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "./ui/select";

type Revision = { version: string; sha: string };
export type Selection = { item: Package; source: boolean };
type Props = Selection & {
    lang: number;
    preferred: string;
    remember: (p: Package, target: string, activated?: boolean) => void;
    close: () => void;
    finish: (error: string) => Promise<void>;
    setBusy: (v: "updating" | null) => void;
};
function displayVersion(version: string) {
    return version.split(",")[0];
}
export function Versions({
    item,
    source,
    lang,
    preferred,
    remember,
    close,
    finish,
    setBusy,
}: Props) {
    const { id, cask, current, latest, tap } = item;
    const t = (key: keyof typeof labels) => labels[key][lang];
    const [choice, select] = useState(
        source ? (preferred ? "source:" + preferred : "current") : "latest",
    );
    const [query, search] = useState("");
    const [typed, write] = useState("");
    const [variants, setVariants] = useState<string[]>();
    const [history, setHistory] = useState<Revision[]>();
    const [historyError, historyFailed] = useState(false);
    const [error, fail] = useState("");
    useIssue(
        "Homebrew · " + id,
        error ? message(error, lang) : historyError ? t("historyOffline") : "",
    );
    const [plan, preview] = useState("");
    const [working, work] = useState(false);
    const official = tap === (cask ? "homebrew/cask" : "homebrew/core");
    const archived =
        cask && (tap.startsWith("octodeck/archive-") || tap.startsWith("toolatlas/archive-"));
    const canReadHistory = (official || archived) && !id.includes("@");
    useEffect(() => {
        let active = true;
        void invoke<string[]>("version_options", { id, cask, source })
            .then((list) => {
                if (active) {
                    setVariants(
                        source
                            ? (list ?? [])
                            : (list ?? []).toSorted((a, b) =>
                                  b.localeCompare(a, "en", { numeric: true }),
                              ),
                    );
                }
                return undefined;
            })
            .catch((e: unknown) => {
                if (active) {
                    fail(String(e));
                    setVariants([]);
                }
            });
        if (!source && canReadHistory) {
            void invoke<Revision[]>("version_history", { id, cask })
                .then((list) => {
                    if (active) {
                        setHistory(list ?? []);
                    }
                    return undefined;
                })
                .catch(() => {
                    if (active) {
                        setHistory([]);
                        historyFailed(true);
                    }
                });
        }
        return () => {
            active = false;
        };
    }, [id, cask, source, canReadHistory]);
    const [kind, value = ""] = choice.split(":");
    const target = kind === "custom" ? typed.trim() : value;
    const manual = source && !cask && !item.dependency;
    const mapping = manual && kind === "source" && otherName(id, target);
    const options = React.useMemo(
        () =>
            manual
                ? sourceOptions(id, variants ?? [], query, target)
                : { exact: variants ?? [], matches: [] },
        [id, manual, variants, query, target],
    );
    const change = useCallback((v: string) => {
        select(v);
        preview("");
        fail("");
    }, []);
    const filter = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            search(e.target.value.toLowerCase());
            change("current");
        },
        [change],
    );
    const pick = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            change("source:" + e.currentTarget.value);
            search("");
        },
        [change],
    );
    const enter = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        write(e.target.value);
        preview("");
        fail("");
    }, []);
    const save = useCallback(() => {
        remember(item, target);
        close();
    }, [item, target, remember, close]);
    const dismiss = useCallback(
        (open: boolean) => {
            if (!open && !working) {
                close();
            }
        },
        [working, close],
    );
    const edit = useCallback(() => preview(""), []);
    const run = useCallback(async () => {
        if (working) {
            return;
        }
        if (plan) {
            close();
        }
        work(true);
        fail("");
        setBusy("updating");
        const choiceData = {
            id,
            cask,
            kind: mapping ? "mapping" : kind === "custom" ? "formula" : kind,
            target,
        };
        let failure = "";
        try {
            const result = await invoke<string | null>("apply_version", {
                choice: choiceData,
                confirmed: plan || null,
            });
            if (!plan && result) {
                preview(result);
            } else if (plan && result === null && source) {
                remember(item, mapping ? target : "", mapping);
            }
        } catch (e) {
            failure = String(e) || "error";
        }
        if (plan) {
            await finish(failure);
        } else {
            fail(failure);
            work(false);
            setBusy(null);
        }
    }, [
        id,
        cask,
        kind,
        target,
        mapping,
        plan,
        working,
        source,
        item,
        remember,
        close,
        finish,
        setBusy,
    ]);
    const title = t(source ? "switchSource" : "selectVersion");
    const waiting = !variants || (!source && canReadHistory && !history);
    const missing = source && kind === "source" && !variants?.includes(target);
    const invalid =
        missing || kind === "current" || (kind === "custom" && !/^\d+(?:\.\d+)*$/u.test(target));
    const archiveVersions = (history ?? []).filter(
        (r) => r.version !== displayVersion(current) && r.version !== displayVersion(latest),
    );
    return (
        <Dialog.Root open onOpenChange={dismiss}>
            <Dialog.Portal>
                <Dialog.Overlay className="veil" />
                <Dialog.Content className="confirmation modal version-dialog">
                    <Dialog.Title>{title}</Dialog.Title>
                    <Dialog.Description>
                        {item.name} · {tap}
                        {current ? " · " + current : ""}
                    </Dialog.Description>
                    <Select value={choice} disabled={working || !!plan} onValueChange={change}>
                        <SelectTrigger aria-label={title}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent position="popper" className="version-options">
                            <SelectGroup>
                                {source ? (
                                    <SelectItem value="current">
                                        {tap} · {t("currentSource")}
                                    </SelectItem>
                                ) : (
                                    <SelectItem value="latest">
                                        {t("latestStable")}
                                        {latest && !archived ? " · " + latest : ""}
                                    </SelectItem>
                                )}
                                {source && preferred && !options.exact.includes(preferred) && (
                                    <SelectItem value={"source:" + preferred} disabled>
                                        {preferred}
                                    </SelectItem>
                                )}
                                {options.exact.map((v) => (
                                    <SelectItem
                                        key={v}
                                        value={(source ? "source:" : "variant:") + v}
                                    >
                                        {v}
                                    </SelectItem>
                                ))}
                                {archiveVersions.map((r) => (
                                    <SelectItem
                                        key={r.sha}
                                        value={cask ? "archive:" + r.sha : "formula:" + r.version}
                                    >
                                        {r.version} · {t("archive")}
                                    </SelectItem>
                                ))}
                                {!source && !cask && !id.includes("@") && (
                                    <SelectItem value="custom">{t("enterVersion")}</SelectItem>
                                )}
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                    {kind === "custom" && (
                        <Input
                            aria-label={t("version")}
                            placeholder="1.2.3"
                            value={typed}
                            disabled={working || !!plan}
                            onChange={enter}
                        />
                    )}

                    {waiting && <small>{t("loading")}</small>}
                    {manual && !plan && (
                        <div className="match-target">
                            <label htmlFor="formula-search">{t("matchFormula")}</label>
                            <Input
                                id="formula-search"
                                type="search"
                                value={query}
                                placeholder={t("searchFormula")}
                                onChange={filter}
                                disabled={working}
                            />
                            {(!mapping || query) && (
                                <div className="match-list">
                                    {options.matches.map((full) => (
                                        <Button
                                            key={full}
                                            variant="ghost"
                                            value={full}
                                            disabled={working}
                                            onClick={pick}
                                        >
                                            <b>{full.split("/").at(-1)}</b>
                                            <small>{full.slice(0, full.lastIndexOf("/"))}</small>
                                        </Button>
                                    ))}
                                </div>
                            )}
                            {query && !waiting && !options.matches.length && (
                                <small>{t("empty")}</small>
                            )}
                        </div>
                    )}
                    {source && <p>{t(mapping ? "mappingHint" : "sourceHint")}</p>}
                    {source && !waiting && !variants.length && <small>{t("noSources")}</small>}
                    {!source &&
                        !waiting &&
                        !historyError &&
                        !variants.length &&
                        !archiveVersions.length && <small>{t("noHistory")}</small>}
                    {kind === "latest" && archived && (
                        <p className="caution">{t("restoreStable")}</p>
                    )}
                    {kind === "archive" && <p className="caution">{t("archiveHint")}</p>}
                    {kind === "variant" && cask && <p>{t("variantHint")}</p>}
                    {(kind === "custom" || kind === "formula" || (!cask && kind === "variant")) && (
                        <p>{t("formulaHint")}</p>
                    )}
                    {mapping && item.linked === false && <small>{t("noCommands")}</small>}
                    {plan && <pre>{plan}</pre>}

                    <div className="batch">
                        {source && !plan && !query && target !== preferred && (
                            <Button variant="outline" disabled={working || missing} onClick={save}>
                                {t("saveSource")}
                            </Button>
                        )}
                        {(!source || kind === "source") && (
                            <Button
                                disabled={working || invalid || (mapping && item.linked === false)}
                                onClick={run}
                            >
                                {t(working ? "checking" : plan ? "confirm" : "preview")}
                            </Button>
                        )}
                        {plan && (
                            <Button variant="outline" disabled={working} onClick={edit}>
                                {t("back")}
                            </Button>
                        )}
                        <Button variant="ghost" disabled={working} onClick={close}>
                            {t("cancel")}
                        </Button>
                    </div>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}
