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
import { notifications, trustTarget } from "@/notifications";

const icons = { warning: TriangleAlert, failure: CircleX, info: Info };

type Props = {
    setBusy: (value: "updating" | null) => void;
    refresh: () => Promise<void>;
    warning: string;
    error: string;
    lang: number;
    busy: boolean;
    updates: number;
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
                    await refresh();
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
                    {labels[plan ? "confirm" : "trustNow"][lang]} · {tap}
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

const dismissed = new Set<string>();

export function Notifications({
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
    const seen = new Map<string, number>();
    const tone = rows.some((r) => r.severity === "failure")
        ? "danger"
        : rows.some((r) => r.severity === "warning")
          ? "caution"
          : rows.length
            ? "upgrade"
            : undefined;
    return (
        <DropdownMenu label={labels.notifications[lang]} icon={Bell} tone={tone}>
            <DropdownMenuLabel className="notice-heading">
                {labels.notifications[lang]}
                {rows.length > 0 && <span>{rows.length}</span>}
            </DropdownMenuLabel>
            {rows.length > 0 && (
                <div className="notice-list">
                    <Table aria-label={labels.notifications[lang]}>
                        <TableBody>
                            {rows.map(({ severity, text }) => {
                                const id = severity + ":" + text;
                                const occurrence = (seen.get(id) ?? 0) + 1;
                                seen.set(id, occurrence);
                                const tap = trustTarget(text);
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
            <DropdownMenuGroup>
                <DropdownMenuItem disabled={busy} onSelect={goUpdates}>
                    <CircleArrowUp />
                    {labels.updates[lang]} · {updates}
                </DropdownMenuItem>
            </DropdownMenuGroup>
        </DropdownMenu>
    );
}
