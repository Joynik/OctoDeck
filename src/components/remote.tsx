import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { labels, message } from "@/i18n";
import { useIssue } from "@/issues";
import { save, saved } from "@/preferences";

import Choice from "./choice";
import type { Submit } from "./operation-queue";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { PageHeader } from "./ui/page-header";
type Row = {
    id: string;
    cask: boolean;
    current: string;
    latest: string;
    pinned: boolean;
    outdated: boolean;
};
type Request = { id: string; cask: boolean; op: string; host: string };
export default function Remote({
    lang,
    submit,
    back,
}: {
    lang: number;
    submit: Submit;
    back: () => void;
}) {
    const t = (key: keyof typeof labels) => labels[key][lang];
    const [profiles, setProfiles] = React.useState(() => saved("remoteHosts"));
    const [host, change] = React.useState(profiles[0] ?? "");
    const [items, show] = React.useState<Row[]>();
    const [query, search] = React.useState("");
    const [kind, setKind] = React.useState(0);
    const options = React.useMemo(() => ["Formula", "Cask"], []);
    const [plan, preview] = React.useState<{ request: Request; command: string }>();
    const [busy, wait] = React.useState(false);
    const [error, fail] = React.useState("");
    const active = React.useRef("");
    const generation = React.useRef(0);
    useIssue("SSH", message(error, lang));
    const reset = React.useCallback((value: string) => {
        generation.current++;
        active.current = "";
        change(value);
        show(undefined);
        preview(undefined);
        fail("");
        search("");
    }, []);
    const edit = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => reset(e.currentTarget.value),
        [reset],
    );
    const pick = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => reset(e.currentTarget.value),
        [reset],
    );
    const changeKind = React.useCallback((value: number) => {
        generation.current++;
        wait(false);
        preview(undefined);
        setKind(value);
    }, []);
    const filter = React.useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        search(e.currentTarget.value);
        preview(undefined);
    }, []);
    const connect = React.useCallback(async () => {
        const token = ++generation.current;
        wait(true);
        fail("");
        preview(undefined);
        show(undefined);
        try {
            const rows = await invoke<Row[]>("remote_inventory", { host });
            if (token !== generation.current) {
                return;
            }
            active.current = host;
            show(rows);
            const next = [host, ...saved("remoteHosts").filter((h) => h !== host)].slice(0, 10);
            setProfiles(next);
            save("remoteHosts", next);
        } catch (e) {
            if (token === generation.current) {
                fail(String(e));
            }
        } finally {
            if (token === generation.current) {
                wait(false);
            }
        }
    }, [host]);
    const inspect = React.useCallback(
        async (e: React.MouseEvent<HTMLButtonElement>) => {
            const token = ++generation.current;
            const { value, dataset } = e.currentTarget;
            const request = {
                host,
                id: value,
                cask: dataset.cask === "true",
                op: dataset.op ?? "install",
            };
            wait(true);
            fail("");
            preview(undefined);
            try {
                const command = await invoke<string>("remote_action", {
                    ...request,
                    confirmed: null,
                });
                if (token === generation.current) {
                    preview({ command, request });
                }
            } catch (err) {
                if (token === generation.current) {
                    fail(String(err));
                }
            } finally {
                if (token === generation.current) {
                    wait(false);
                }
            }
        },
        [host],
    );
    const cancel = React.useCallback(() => preview(undefined), []);
    const confirm = React.useCallback(() => {
        if (!plan || plan.request.host !== host) {
            return;
        }
        const { command, request } = plan;
        preview(undefined);
        submit({
            manager: "brew",
            title: command,
            keys: [JSON.stringify(["ssh", host, request.id, request.cask])],
            run: async () => {
                try {
                    await invoke("remote_action", { ...request, confirmed: command });
                } catch (err) {
                    if (active.current === host) {
                        wait(false);
                        show(undefined);
                        preview(undefined);
                        generation.current++;
                        active.current = "";
                    }
                    throw err;
                }
                if (active.current === host) {
                    await connect();
                }
            },
        });
    }, [host, plan, submit, connect]);
    React.useEffect(
        () => () => {
            generation.current++;
            active.current = "";
        },
        [],
    );
    const rows = items?.filter((p) => p.id.toLowerCase().includes(query.trim().toLowerCase()));
    return (
        <section className="dashboard">
            <div className="dashboard-inner">
                <PageHeader title={t("remote")}>
                    <Button variant="ghost" onClick={back}>
                        {t("back")}
                    </Button>
                </PageHeader>
                <p>{t("sshHint")}</p>
                <div className="bar">
                    <Input
                        value={host}
                        disabled={busy}
                        onChange={edit}
                        placeholder="user@Kiri.local"
                        aria-label={t("remote")}
                    />
                    <Button disabled={busy || !host} onClick={connect}>
                        {t(items ? "refresh" : "sshConnect")}
                    </Button>
                </div>
                {profiles.map((h) => (
                    <Button key={h} variant="ghost" value={h} disabled={busy} onClick={pick}>
                        {h}
                    </Button>
                ))}
                {busy && <output>{t("checking")}</output>}
                {items && (
                    <>
                        <h2>Homebrew · {host}</h2>
                        <div className="bar">
                            <Input
                                type="search"
                                aria-label={t("search")}
                                placeholder={t("search")}
                                value={query}
                                onChange={filter}
                                disabled={busy}
                            />
                            <Choice
                                label={t("category")}
                                options={options}
                                change={changeKind}
                                value={kind}
                            />
                            <Button
                                variant="outline"
                                onClick={inspect}
                                value={query.trim()}
                                data-cask={kind === 1}
                                disabled={busy || !query.trim()}
                            >
                                {t("preview")} · {t("install")}
                            </Button>
                        </div>
                        {plan && (
                            <div className="plan">
                                <pre>{plan.command}</pre>
                                <Button onClick={confirm}>{t("confirm")}</Button>
                                <Button variant="ghost" onClick={cancel}>
                                    {t("cancel")}
                                </Button>
                            </div>
                        )}
                        {rows?.slice(0, 100).map((p) => (
                            <div className="utility" key={String(p.cask) + p.id}>
                                <span>
                                    <b>{p.id}</b>
                                    <small>
                                        {p.cask ? "Cask" : "Formula"} · {p.current}{" "}
                                        {p.outdated && "→ " + p.latest}
                                    </small>
                                </span>
                                {p.pinned ? (
                                    t("pinned")
                                ) : (
                                    <>
                                        {p.outdated && (
                                            <Button
                                                disabled={busy}
                                                variant="outline"
                                                data-op="upgrade"
                                                data-cask={p.cask}
                                                value={p.id}
                                                onClick={inspect}
                                            >
                                                {t("upgrade")}
                                            </Button>
                                        )}
                                        <Button
                                            disabled={busy}
                                            variant="ghost"
                                            data-op="uninstall"
                                            data-cask={p.cask}
                                            value={p.id}
                                            onClick={inspect}
                                        >
                                            {t("remove")}
                                        </Button>
                                    </>
                                )}
                            </div>
                        ))}
                        {rows && (
                            <small>
                                {Math.min(100, rows.length)} / {rows.length}
                            </small>
                        )}
                    </>
                )}
            </div>
        </section>
    );
}
