import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { labels, message } from "@/i18n";
import { useSettingsIssue } from "@/issues";
import { persisted, portable, saveSettings } from "@/preferences";

import { Button } from "./ui/button";
import { Input } from "./ui/input";
type Remote = { revision: string; owner: string; payload: null | { format: 1; settings: unknown } };
type Action = "inspect" | "create" | "push" | "pull";
export function Backup({ lang, locked }: { lang: number; locked: boolean }) {
    const allowed = React.useRef(false);
    React.useEffect(() => {
        allowed.current = !locked;
        return () => {
            allowed.current = false;
        };
    }, [locked]);
    const [name, set] = React.useState("toolatlas-backup");
    const [remote, show] = React.useState<Remote>();
    const [pending, ask] = React.useState<Action>();
    const [busy, wait] = React.useState(false);
    const [error, fail] = React.useState("");
    const [done, success] = React.useState(false);
    const t = (k: keyof typeof labels) => labels[k][lang];
    useSettingsIssue("GitHub · " + t("backup"), message(error, lang));
    const edit = React.useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        set(e.currentTarget.value);
        show(undefined);
        ask(undefined);
        success(false);
    }, []);
    const cancel = React.useCallback(() => ask(undefined), []);
    const run = React.useCallback(
        async (e: React.MouseEvent<HTMLButtonElement>) => {
            const action = e.currentTarget.value as Action;
            fail("");
            success(false);
            if (action !== "inspect" && pending !== action) {
                ask(action);
                return;
            }
            wait(true);
            ask(undefined);
            try {
                if (action === "pull") {
                    if (remote?.payload?.format !== 1) {
                        throw new Error("backupError");
                    }
                    const patch = portable(remote.payload.settings);
                    await invoke("authorize_restore");
                    if (!allowed.current) {
                        throw new Error("busy");
                    }
                    saveSettings(patch);
                    await persisted();
                    if (allowed.current) {
                        location.reload();
                    }
                    return;
                }
                const data = action === "push" ? { format: 1, settings: portable() } : null;
                const result = await invoke<Remote>("github_backup", {
                    name,
                    action,
                    expected: remote ? remote.owner + ":" + remote.revision : null,
                    data,
                });
                if (result.payload) {
                    if (result.payload.format !== 1) {
                        throw new Error("backupError");
                    }
                    portable(result.payload.settings);
                }
                show(result);
                success(action === "push");
            } catch (err) {
                show(undefined);
                fail(err instanceof Error ? err.message : String(err));
            } finally {
                wait(false);
            }
        },
        [name, pending, remote],
    );
    return (
        <>
            <h2>{t("backup")}</h2>
            <p className="muted">{t("backupHint")}</p>
            <fieldset disabled={busy} className="flex flex-wrap items-center gap-2">
                <Input
                    className="max-w-60"
                    value={name}
                    onChange={edit}
                    maxLength={100}
                    aria-label={t("backup")}
                />
                {pending ? (
                    <>
                        <Button
                            disabled={locked && pending === "pull"}
                            value={pending}
                            onClick={run}
                        >
                            {t("confirm")} · {t(pending)}
                        </Button>
                        <Button variant="ghost" onClick={cancel}>
                            {t("cancel")}
                        </Button>
                    </>
                ) : (
                    <>
                        <Button variant="outline" value="inspect" onClick={run}>
                            {t("inspect")}
                        </Button>
                        {!remote && (
                            <Button variant="outline" value="create" onClick={run}>
                                {t("create")}
                            </Button>
                        )}
                        {remote && (
                            <Button variant="outline" value="push" onClick={run}>
                                {t("push")}
                            </Button>
                        )}
                        {remote?.payload && (
                            <Button disabled={locked} variant="outline" value="pull" onClick={run}>
                                {t("pull")}
                            </Button>
                        )}
                    </>
                )}
            </fieldset>
            {remote && (
                <p>
                    {remote.owner}/{name} · {remote.revision.slice(0, 8)} {done && t("done")}
                </p>
            )}
            {remote?.payload && (
                <details>
                    <summary>{t("preview")} · GitHub</summary>
                    <pre>{JSON.stringify(remote.payload.settings, null, 2)}</pre>
                </details>
            )}
            {pending === "push" && (
                <details open>
                    <summary>{t("preview")} · Mac</summary>
                    <pre>{JSON.stringify(portablePreview(), null, 2)}</pre>
                </details>
            )}
        </>
    );
}
function portablePreview() {
    try {
        return portable();
    } catch {
        return null;
    }
}
