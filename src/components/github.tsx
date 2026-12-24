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
const login = "gh auth login --hostname github.com --web";
export function GitHubSettings({ lang, locked }: { lang: number; locked: boolean }) {
    const [mode, change] = usePreference("githubCli", 2);
    const [status, set] = React.useState<"ghConnected" | "ghPublic" | "ghMissing" | "checking">();
    const [error, fail] = React.useState("");
    useSettingsIssue("GitHub CLI", error);
    const [opening, open] = React.useState(false);
    const requested = React.useRef(false);
    const checking = React.useRef(false);
    const check = React.useCallback(async () => {
        if (checking.current) {
            return;
        }
        checking.current = true;
        set((previous) => previous ?? "checking");
        fail("");
        try {
            const value = await invoke<string>("github_status");
            if (value === "connected" && requested.current) {
                requested.current = false;
                change(1);
            }
            set(
                value === "connected"
                    ? "ghConnected"
                    : value === "missing"
                      ? "ghMissing"
                      : "ghPublic",
            );
        } catch (e) {
            set(undefined);
            fail(String(e));
        } finally {
            checking.current = false;
        }
    }, [change]);
    React.useEffect(() => {
        const refresh = () => void check();
        refresh();
        window.addEventListener("focus", refresh);
        return () => window.removeEventListener("focus", refresh);
    }, [check]);
    const signIn = React.useCallback(async () => {
        open(true);
        fail("");
        requested.current = true;
        try {
            await invoke("github_login");
        } catch (e) {
            requested.current = false;
            fail(String(e));
        } finally {
            open(false);
        }
    }, []);

    const toggle = React.useCallback(
        (value: boolean | string) => {
            requested.current = false;
            change(value === true ? 1 : 0);
            if (value === true) {
                void check();
            }
        },
        [change, check],
    );
    return (
        <>
            <h2>GitHub</h2>
            <div className="setting">
                <span>
                    GitHub CLI · {status && labels[status][lang]}
                    {status === "ghMissing" ? (
                        <small>https://cli.github.com</small>
                    ) : (
                        status !== "ghConnected" && <small>{labels.ghFlow[lang]}</small>
                    )}
                </span>
                {status !== "ghConnected" && (
                    <Button
                        variant="outline"
                        disabled={
                            locked || opening || status === "checking" || status === "ghMissing"
                        }
                        onClick={signIn}
                    >
                        {labels.ghLogin[lang]}
                    </Button>
                )}
                <Button
                    variant="ghost"
                    title={labels.checkManagers[lang]}
                    disabled={opening || status === "checking"}
                    onClick={check}
                >
                    {labels.checkManagers[lang]}
                </Button>
            </div>
            <label className="setting">
                <span>
                    {labels.githubCli[lang]}
                    <small>{labels.ghHint[lang]}</small>
                </span>
                <Checkbox checked={!!mode} onCheckedChange={toggle} />
            </label>
            {status !== "ghConnected" && status !== "ghMissing" && (
                <div className="setting">
                    <code>{login}</code>
                    <CopyButton text={login} lang={lang} />
                </div>
            )}
            {!!mode && status === "ghConnected" && <Backup locked={locked} lang={lang} />}{" "}
        </>
    );
}
