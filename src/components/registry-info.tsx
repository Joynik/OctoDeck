import { invoke } from "@tauri-apps/api/core";
import { ExternalLink } from "lucide-react";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { downloads } from "@/downloads";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";

import { ReleaseNotes } from "./news";
import { Button } from "./ui/button";
import { WeeklyBars } from "./weekly-bars";

type Info = {
    url: string;
    latest: string;
    description?: string;
    date?: string;
    author?: string;
    license?: string;
    runtime?: string;
    bytes?: number;
    home?: string;
    docs?: string;
    repo?: string;
    dependencies?: string[];
    versions: string[];
};
type Stats = { stars?: number; issues?: number; days?: Record<string, number> };
type Source = "npm" | "cargo" | "uv";
type Props = {
    manager: Source;
    name: string;
    version: string;
    lang: number;
    following: string[];
    toggle: (repository: string) => void;
};
const registries = { npm: "npm", cargo: "crates.io", uv: "PyPI" };
const runtimes = { npm: "Node.js", cargo: "Rust", uv: "Python" };
function cached<T>() {
    const entries = new Map<string, { until: number; task: Promise<T> }>();
    return (command: string, args: Record<string, string>) => {
        const key = JSON.stringify([command, args]);
        const now = Date.now();
        const existing = entries.get(key);
        if (existing && existing.until > now) {
            return existing.task;
        }
        if (entries.size >= 100) {
            entries.delete(entries.keys().next().value ?? "");
        }
        const task = invoke<T>(command, args).catch((err: unknown) => {
            entries.delete(key);
            throw err;
        });
        entries.set(key, { task, until: now + 900000 });
        return task;
    };
}
const metadata = cached<Info>();
const stats = cached<Stats>();
export function RegistryInfo({ manager, name, version, lang, following, toggle }: Props) {
    const [info, set] = useState<Info>();
    const [github, show] = useState<Stats>();
    const [counts, report] = useState<ReturnType<typeof downloads>>();
    const [error, fail] = useState("");
    const [opened, open] = useState(false);
    const t = (k: keyof typeof labels) => labels[k][lang];
    const locale = ["en", "ru", "uk"][lang];
    useIssue(registries[manager] + " · " + name, error === "offline" ? t("offlineFeed") : error);
    useEffect(() => {
        let active = true;
        const failed = () => {
            if (active) {
                fail("offline");
            }
        };
        const timer = window.setTimeout(() => {
            void metadata("registry_info", { manager, name, version })
                .then((data) => {
                    if (!active || !data) {
                        return undefined;
                    }
                    set(data);
                    if (data.repo) {
                        void stats("registry_stats", { source: "github", name: data.repo })
                            .then((value) => active && show(value))
                            .catch(failed);
                    }
                    if (manager !== "uv") {
                        void stats("registry_stats", { source: manager, name })
                            .then((value) => {
                                if (active && value?.days) {
                                    report(downloads(value.days));
                                }
                                return undefined;
                            })
                            .catch(failed);
                    }
                    return undefined;
                })
                .catch(failed);
        }, 220);
        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [manager, name, version]);
    const visit = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
        void invoke("open_website", { address: e.currentTarget.value }).catch((err: unknown) =>
            fail(String(err)),
        );
    }, []);
    const expand = useCallback((e: React.SyntheticEvent<HTMLDetailsElement>) => {
        if (e.currentTarget.open) {
            open(true);
        }
    }, []);
    if (!info) {
        return error ? null : <p className="pending">{t("loading")}</p>;
    }
    const link = (url: string | undefined, label: string) =>
        url && (
            <Button variant="ghost" size="sm" value={url} title={url} onClick={visit}>
                {label}
                <ExternalLink />
            </Button>
        );
    const pair = (label: string, value?: string | number) =>
        value !== undefined &&
        value !== null &&
        value !== "" && (
            <>
                <dt>{label}</dt>
                <dd>{value.toLocaleString(locale)}</dd>
            </>
        );
    const date = Date.parse(info.date ?? "");
    const repo = info.repo ? "https://github.com/" + info.repo : undefined;
    return (
        <section className="registry-info">
            <p className="select-text">{info.description}</p>
            <div className="flex flex-wrap gap-1">
                {link(info.url, registries[manager])}
                {link(repo, "GitHub")}
                {info.home !== repo && link(info.home, t("website"))}
                {info.docs !== info.home && link(info.docs, t("registryDocs"))}
            </div>
            <dl>
                {pair(t("registryLatest"), info.latest)}
                {Number.isFinite(date) &&
                    pair(t("registryDate"), new Date(date).toLocaleDateString(locale))}
                {pair("GitHub ★", github?.stars)}
                {pair(t("openIssues"), github?.issues)}
                {pair(t("downloadWeek"), counts?.week)}
                {pair(t("downloadMonth"), counts?.month)}
            </dl>
            {counts && counts.weeks.length > 0 && (
                <>
                    <small>{t("weeklyDownloads")}</small>
                    <WeeklyBars weekly={counts.weeks} locale={locale} />
                </>
            )}
            <dl>
                {pair(t("registryAuthor"), info.author)}
                {pair(t("registryLicense"), info.license)}
                {pair(runtimes[manager], info.runtime)}
                {info.bytes !== undefined &&
                    info.bytes !== null &&
                    pair(
                        t(manager === "cargo" ? "archiveBytes" : "registryBytes"),
                        (info.bytes / 1048576).toLocaleString(locale, {
                            maximumFractionDigits: 2,
                        }) + " MiB",
                    )}
            </dl>
            {info.repo && (
                <details onToggle={expand}>
                    <summary>{t("release")} · GitHub</summary>
                    {opened && (
                        <ReleaseNotes
                            repository={info.repo}
                            version={info.latest}
                            lang={lang}
                            following={following}
                            toggle={toggle}
                        />
                    )}
                </details>
            )}
            {!!info.dependencies?.length && (
                <details>
                    <summary>
                        {t("dependencies")} · {info.dependencies.length}
                    </summary>
                    <pre>{info.dependencies.join("\n")}</pre>
                </details>
            )}
            {!!info.versions.length && (
                <details>
                    <summary>
                        {t("registryVersions")} · {info.versions.length}
                    </summary>
                    <pre>{info.versions.join("\n")}</pre>
                </details>
            )}
        </section>
    );
}
