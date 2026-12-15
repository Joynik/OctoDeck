import { invoke } from "@tauri-apps/api/core";
import { CircleCheck, CircleX, ExternalLink, TriangleAlert } from "lucide-react";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { labels } from "@/i18n";
import { useIssue } from "@/issues";

import { Button } from "./ui/button";

type Info = {
    description?: string;
    installs?: number;
    stars?: string;
    firstSeen?: string;
    weekly: number[];
    audits: { name: string; status: string; id: string }[];
};
const memo = new Map<string, { data: Info; time: number }>();
export function SkillInfo({ id, lang }: { id: string; lang: number }) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const [info, set] = useState<Info | null>(() => {
        const old = memo.get(id);
        return old && Date.now() - old.time < 300000 ? old.data : null;
    });
    const [failed, fail] = useState(false);
    const [error, report] = useState("");
    useIssue("skills.sh · " + id.split("/").at(-1), failed ? t("offlineFeed") : error);
    useEffect(() => {
        if (info) {
            return undefined;
        }
        let active = true;
        const timer = window.setTimeout(() => {
            void invoke<Info>("skill_info", { id })
                .then((data) => {
                    if (active) {
                        if (memo.size >= 60) {
                            memo.clear();
                        }
                        memo.set(id, { data, time: Date.now() });
                        set(data);
                    }
                    return undefined;
                })
                .catch(() => active && fail(true));
        }, 180);
        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [id, info]);
    const open = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
        void invoke("open_website", { address: e.currentTarget.value }).catch((err: unknown) =>
            report(String(err)),
        );
    }, []);
    const locale = ["en", "ru", "uk"][lang];
    const date = info?.firstSeen ? Date.parse(info.firstSeen) : Number.NaN;
    const repo = id.split("/").slice(3, 5).join("/");
    return (
        <>
            <div className="batch">
                <Button variant="ghost" value={id} onClick={open}>
                    skills.sh <ExternalLink />
                </Button>
                <Button variant="ghost" value={"https://github.com/" + repo} onClick={open}>
                    GitHub <ExternalLink />
                </Button>
            </div>
            {!info && !failed && <p>{t("checking")}</p>}
            {info && (
                <>
                    <p className="select-text">{info.description}</p>
                    <dl>
                        {info.stars && (
                            <>
                                <dt>GitHub ★</dt>
                                <dd>{info.stars}</dd>
                            </>
                        )}
                        {info.firstSeen && (
                            <>
                                <dt>{t("firstSeen")}</dt>
                                <dd>
                                    {Number.isNaN(date)
                                        ? info.firstSeen
                                        : new Date(date).toLocaleDateString(locale)}
                                </dd>
                            </>
                        )}
                        {typeof info.installs === "number" && (
                            <>
                                <dt>{t("installs")}</dt>
                                <dd>{info.installs.toLocaleString(locale)}</dd>
                            </>
                        )}
                    </dl>
                    {!!info.weekly.length && (
                        <>
                            <small>{t("weekly")}</small>
                            <div className="flex h-12 items-end gap-1 my-2">
                                {info.weekly.map((value, index) => (
                                    <span
                                        key={String(index) + ":" + value}
                                        className="flex-1 rounded-sm bg-primary/60"
                                        title={value.toLocaleString(locale)}
                                        style={barHeight(value, info.weekly)}
                                    />
                                ))}
                            </div>
                        </>
                    )}
                    {!!info.audits.length && (
                        <>
                            <h3>{t("security")}</h3>
                            {info.audits.map((a) => {
                                const status = a.status.toLowerCase();
                                const Icon =
                                    status === "pass"
                                        ? CircleCheck
                                        : status === "fail"
                                          ? CircleX
                                          : TriangleAlert;
                                return (
                                    <Button
                                        className="w-full justify-between"
                                        key={a.id}
                                        variant="ghost"
                                        value={id + "/security/" + a.id}
                                        onClick={open}
                                    >
                                        <Icon
                                            className={
                                                status === "pass"
                                                    ? "upgrade"
                                                    : status === "fail"
                                                      ? "danger"
                                                      : "caution"
                                            }
                                        />
                                        <span className="grow text-left">{a.name}</span>
                                        {a.status}
                                        <ExternalLink />
                                    </Button>
                                );
                            })}
                        </>
                    )}
                </>
            )}
        </>
    );
}

function barHeight(value: number, weekly: number[]) {
    return { height: Math.max(2, (100 * value) / Math.max(1, ...weekly)) + "%" };
}
