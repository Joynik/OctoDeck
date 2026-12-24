import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { usePreference } from "@/appearance";
import { labels } from "@/i18n";
import { useSettingsIssue } from "@/issues";

import { cached } from "../cached-request";
import { Backup } from "./backup";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { CopyButton } from "./ui/copy-button";

type Stats = { stars?: number; issues?: number; forks?: number; pushed?: string };
const stats = cached<Stats>();
export function GitHubStats({ name, lang }: { name: string; lang: number }) {
    const [data, set] = React.useState<Stats>();
    React.useEffect(() => {
        let active = true;
        const timer = setTimeout(() => {
            void stats("registry_stats", { source: "github", name })
                .then((v) => active && set(v))
                .catch(() => undefined);
        }, 220);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [name]);
    if (typeof data?.stars !== "number") {
        return null;
    }
    return (
        <dl>
            <dt>GitHub ★</dt>
            <dd>{data.stars}</dd>
            <dt>Forks</dt>
            <dd>{data.forks ?? "—"}</dd>
            <dt>{labels.openIssues[lang]}</dt>
            <dd>{data.issues ?? "—"}</dd>
            {data.pushed && (
                <>
                    <dt>{labels.lastPush[lang]}</dt>
                    <dd>{data.pushed.slice(0, 10)}</dd>
                </>
            )}
        </dl>
    );
}
type Session =
    | { state: "public" | "missing" }
    | { state: "pending"; code: string }
    | { state: "connected"; login: string };
export function GitHubSettings({ lang, locked }: { lang: number; locked: boolean }) {
    const [mode, change] = usePreference("githubCli", 2);
    const [session, set] = React.useState<Session>();
    const [error, fail] = React.useState("");
    useSettingsIssue("GitHub CLI", error);
    const [opening, open] = React.useState(false);
    const sequence = React.useRef(0);
    const pending = opening || session?.state === "pending";
    const check = React.useCallback(async () => {
        const id = ++sequence.current;
        try {
            const result = await invoke<Session>("github_status");
            if (id === sequence.current) {
                set(result);
            }
        } catch (e) {
            if (id === sequence.current) {
                fail(String(e));
                set({ state: "public" });
            }
        }
    }, []);
    React.useEffect(() => {
        const refresh = () => void check();
        refresh();
        window.addEventListener("focus", refresh);
        return () => {
            window.removeEventListener("focus", refresh);
        };
    }, [check]);
    React.useEffect(() => {
        if (!pending || (session?.state === "pending" && session.code && opening)) {
            return undefined;
        }
        const timer = window.setTimeout(() => void check(), 1000);
        return () => window.clearTimeout(timer);
    }, [pending, check, session, opening]);
    const signIn = React.useCallback(async () => {
        open(true);
        fail("");
        try {
            await invoke("github_login");
            change(1);
        } catch (e) {
            fail(String(e));
        }
        open(false);
        await check();
    }, [change, check]);
    const toggle = React.useCallback(
        (value: boolean | string) => change(value === true ? 1 : 0),
        [change],
    );
    const connected = session?.state === "connected";
    const missing = session?.state === "missing";
    const code = session?.state === "pending" ? session.code : "";
    const status = !session
        ? "checking"
        : missing
          ? "ghMissing"
          : pending
            ? "ghPending"
            : connected
              ? "ghConnected"
              : "ghPublic";
    return (
        <>
            <h2>GitHub</h2>
            <div className="setting">
                <span>
                    <strong>{connected ? "@" + session.login : "GitHub CLI"}</strong> ·{" "}
                    {labels[status][lang]}
                    {missing ? (
                        <small>https://cli.github.com</small>
                    ) : (
                        !connected && <small>{labels[pending ? "ghDevice" : "ghFlow"][lang]}</small>
                    )}
                </span>
                {!connected && !missing && !pending && (
                    <Button variant="outline" disabled={locked || !session} onClick={signIn}>
                        {labels.ghLogin[lang]}
                    </Button>
                )}
                <Button
                    variant="ghost"
                    title={labels.checkManagers[lang]}
                    disabled={!session}
                    onClick={check}
                >
                    {labels.checkManagers[lang]}
                </Button>
            </div>
            {code && (
                <div className="setting">
                    <code className="select-text text-lg tracking-widest">{code}</code>
                    <CopyButton text={code} lang={lang} />
                </div>
            )}
            <label className="setting">
                <span>
                    {labels.githubCli[lang]}
                    <small>{labels.ghHint[lang]}</small>
                </span>
                <Checkbox disabled={pending} checked={!!mode} onCheckedChange={toggle} />
            </label>
            {!!mode && connected && <Backup key={session.login} locked={locked} lang={lang} />}
        </>
    );
}
