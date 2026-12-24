import { invoke } from "@tauri-apps/api/core";
import { CircleCheck, CircleHelp, CircleX, ShieldAlert } from "lucide-react";
import * as React from "react";

import { labels, message } from "@/i18n";
import { useIssue } from "@/issues";

import { Button } from "./ui/button";
type Result = Partial<Record<"bound" | "signature" | "gatekeeper" | "quarantine", boolean | null>>;
export function Protection({ id, lang, path }: { id: string; lang: number; path: string | null }) {
    const [data, set] = React.useState<Result>();
    React.useEffect(() => {
        let active = true;
        void invoke<Result>("protection", { id })
            .then((v) => active && set(v ?? {}))
            .catch(() => active && set({}));
        return () => {
            active = false;
        };
    }, [id]);
    const [confirm, ask] = React.useState(false);
    const [busy, wait] = React.useState(false);
    const [error, fail] = React.useState("");
    useIssue(labels.quarantine[lang], message(error, lang));
    const cancel = React.useCallback(() => ask(false), []);
    const release = React.useCallback(async () => {
        if (!confirm) {
            ask(true);
            return;
        }
        wait(true);
        fail("");
        try {
            await invoke("release_quarantine", { id, confirmed: path });
            set((prev) => ({ ...prev, quarantine: false }));
        } catch (e) {
            fail(String(e));
        } finally {
            ask(false);
            wait(false);
        }
    }, [confirm, id, path]);
    if (!data) {
        return <p className="pending">{labels.loading[lang]}</p>;
    }
    return (
        <>
            <dl>
                {(["signature", "gatekeeper", "quarantine"] as const).map((k) => {
                    const v = data[k],
                        q = k === "quarantine";
                    const label =
                        labels[
                            typeof v !== "boolean"
                                ? "unknown"
                                : q
                                  ? v
                                      ? "present"
                                      : "absent"
                                  : v
                                    ? "passed"
                                    : "rejected"
                        ][lang];
                    const Icon =
                        typeof v !== "boolean"
                            ? CircleHelp
                            : q && v
                              ? ShieldAlert
                              : q || v
                                ? CircleCheck
                                : CircleX;
                    return (
                        <React.Fragment key={k}>
                            <dt>{k === "gatekeeper" ? "Gatekeeper" : labels[k][lang]}</dt>
                            <dd title={label}>
                                <Icon
                                    aria-label={label}
                                    className={
                                        typeof v !== "boolean"
                                            ? ""
                                            : q && v
                                              ? "caution"
                                              : q || v
                                                ? "good"
                                                : "danger"
                                    }
                                />
                            </dd>
                        </React.Fragment>
                    );
                })}
            </dl>
            {path && data.bound && data.signature && data.gatekeeper && data.quarantine && (
                <>
                    {confirm && (
                        <>
                            <p>{labels.trustedOnly[lang]}</p>
                            <code>{path}</code>
                        </>
                    )}
                    <div className="flex gap-2">
                        <Button disabled={busy} variant="outline" onClick={release}>
                            {labels[confirm ? "confirm" : "releaseQuarantine"][lang]}
                        </Button>
                        {confirm && (
                            <Button variant="ghost" disabled={busy} onClick={cancel}>
                                {labels.cancel[lang]}
                            </Button>
                        )}
                    </div>
                </>
            )}
        </>
    );
}
