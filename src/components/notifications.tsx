import { invoke } from "@tauri-apps/api/core";
import { Bell, CircleArrowUp, CircleX, Info, TriangleAlert } from "lucide-react";
import * as React from "react";

import {
    DropdownMenu,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { labels, message } from "@/i18n";
import { isSettingsIssue, publishIssue, useIssues } from "@/issues";
import { notifications, trustTarget } from "@/notifications";

const icons = { warning: TriangleAlert, failure: CircleX, info: Info };

type Props = {
    issuesOnly?: boolean;
    setBusy: (value: "updating" | null) => void;
    refresh: (result: string) => string;
    warning: string;
    error: string;
    lang: number;
    busy: boolean;
    updates: number | undefined;
    goUpdates: () => void;
};

function TrustNotice({
    tap,
    lang,
    busy,
    setBusy,
    refresh,
    hide,
}: Pick<Props, "lang" | "busy" | "setBusy" | "refresh"> & { tap: string; hide: () => void }) {
    const [plan, preview] = React.useState("");
    const [failure, fail] = React.useState("");
    const proceed = React.useCallback(
        async (e: Event) => {
            e.preventDefault();
            if (busy) {
                return;
            }
            setBusy("updating");
            fail("");
            try {
                const value = await invoke<string>("tool", {
                    tool: "trust",
                    input: tap,
                    confirmed: plan || null,
                });
                if (plan) {
                    preview("");
                    refresh(value);
                } else if (value) {
                    preview(value);
                } else {
                    fail(labels.stale[lang]);
                }
            } catch (err) {
                preview("");
                fail(message(String(err), lang));
            } finally {
                setBusy(null);
            }
        },
        [busy, plan, tap, lang, refresh, setBusy],
    );
    const dismiss = React.useCallback(
        (e: Event) => {
            e.preventDefault();
            if (plan) {
                preview("");
            } else {
                hide();
            }
        },
        [hide, plan],
    );
    return (
        <>
            {plan && (
                <>
                    <p>{labels.trustHint[lang]}</p>
                    <code>{plan}</code>
                </>
            )}
            {failure && <p className="danger">{failure}</p>}
            <DropdownMenuGroup className="trust-actions">
                <DropdownMenuItem disabled={busy} onSelect={proceed}>
                    {labels[plan ? "confirm" : "trustNow"][lang]}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={busy} onSelect={dismiss}>
                    {labels[plan ? "cancel" : "hide"][lang]}
                </DropdownMenuItem>
            </DropdownMenuGroup>
        </>
    );
}

function NoticeRow({
    tap,
    lang,
    busy,
    setBusy,
    refresh,
    hide,
    id,
}: Pick<Props, "lang" | "busy" | "setBusy" | "refresh"> & {
    tap: string;
    hide: (id: string) => void;
    id: string;
}) {
    const dismiss = React.useCallback(() => hide(id), [hide, id]);
    return (
        <TrustNotice
            tap={tap}
            lang={lang}
            busy={busy}
            setBusy={setBusy}
            refresh={refresh}
            hide={dismiss}
        />
    );
}

function HideIssue({ source, lang }: { source: string; lang: number }) {
    const dismiss = React.useCallback(
        (event: Event) => {
            event.preventDefault();
            publishIssue(source, "");
        },
        [source],
    );
    return (
        <DropdownMenuGroup>
            <DropdownMenuItem onSelect={dismiss}>{labels.hide[lang]}</DropdownMenuItem>
        </DropdownMenuGroup>
    );
}
const dismissed = new Set<string>();

export function Notifications({
    issuesOnly,
    warning,
    error,
    lang,
    busy,
    updates,
    goUpdates,
    setBusy,
    refresh,
}: Props) {
    const [hidden, setHidden] = React.useState<string[]>(() => [...dismissed]);
    const hide = React.useCallback((id: string) => {
        dismissed.add(id);
        setHidden([...dismissed]);
    }, []);
    const rows = React.useMemo(
        () => notifications(warning, message(error, lang)).filter((r) => !hidden.includes(r.text)),
        [warning, error, lang, hidden],
    );
    const issues = useIssues();
    const extra = Object.entries(issues)
        .filter(([source]) => !issuesOnly || isSettingsIssue(source))
        .map(([source, text]) => ({
            source,
            severity: "failure" as const,
            text: source + " · " + text,
        }));
    if (issuesOnly && !extra.length) {
        return null;
    }
    const all = issuesOnly ? extra : [...extra, ...rows];
    const seen = new Map<string, number>();
    const tone = all.some((r) => r.severity === "failure")
        ? "danger"
        : all.some((r) => r.severity === "warning")
          ? "caution"
          : all.length
            ? "upgrade"
            : undefined;
    return (
        <DropdownMenu label={labels.notifications[lang]} icon={Bell} tone={tone}>
            <DropdownMenuLabel className="notice-heading">
                {labels.notifications[lang]}
                {all.length > 0 && <span>{all.length}</span>}
            </DropdownMenuLabel>
            {all.length > 0 && (
                <div className="notice-list">
                    <Table aria-label={labels.notifications[lang]}>
                        <TableBody>
                            {all.map(({ severity, text }, index) => {
                                const id = severity + ":" + text;
                                const occurrence = (seen.get(id) ?? 0) + 1;
                                seen.set(id, occurrence);
                                const tap = index < extra.length ? null : trustTarget(text);
                                const Icon = icons[severity],
                                    title = labels[severity][lang];
                                return (
                                    <TableRow key={id + ":" + occurrence} data-severity={severity}>
                                        <TableCell title={title}>
                                            <Icon />
                                            <span className="sr-only">{title}</span>
                                        </TableCell>
                                        <TableCell>
                                            {text || title}
                                            {index < extra.length && (
                                                <HideIssue
                                                    source={extra[index].source}
                                                    lang={lang}
                                                />
                                            )}
                                            {tap && (
                                                <NoticeRow
                                                    id={text}
                                                    tap={tap}
                                                    lang={lang}
                                                    busy={busy}
                                                    setBusy={setBusy}
                                                    refresh={refresh}
                                                    hide={hide}
                                                />
                                            )}
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </div>
            )}
            {!all.length && updates === undefined && (
                <DropdownMenuLabel>{labels.noNotices[lang]}</DropdownMenuLabel>
            )}
            {updates !== undefined && (
                <DropdownMenuGroup>
                    <DropdownMenuItem disabled={busy} onSelect={goUpdates}>
                        <CircleArrowUp />
                        {labels.updates[lang]} · {updates}
                    </DropdownMenuItem>
                </DropdownMenuGroup>
            )}
        </DropdownMenu>
    );
}
