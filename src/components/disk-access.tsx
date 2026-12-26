import { invoke } from "@tauri-apps/api/core";
import { CircleCheck, ExternalLink, Folder, Lock, RefreshCw } from "lucide-react";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { labels } from "@/i18n";
import { useSettingsIssue } from "@/issues";

import type { Group } from "./managers";
import { Button } from "./ui/button";

type Access = { name: string; path: string; state: "accessible" | "absent" | "noTools" | "denied" };
const icons = { accessible: CircleCheck, absent: Folder, noTools: Folder, denied: Lock };
export function DiskAccess({ lang, enabled }: { lang: number; enabled: Group[] }) {
    const [paths, set] = useState<Access[]>([]);
    const [error, fail] = useState("");
    const [busy, wait] = useState(true);
    const t = (k: keyof typeof labels) => labels[k][lang];
    useSettingsIssue(t("diskAccess"), error);
    const generation = React.useRef(0);
    const load = useCallback(
        (recheck: boolean) => {
            const ticket = ++generation.current;

            return invoke<Access[]>("disk_access", { recheck, enabled })
                .then((result) => {
                    if (ticket !== generation.current) {
                        return undefined;
                    }
                    set(result ?? []);
                    fail("");
                    return undefined;
                })
                .catch((err: unknown) => {
                    if (ticket === generation.current) {
                        fail(String(err));
                    }
                })
                .finally(() => {
                    if (ticket === generation.current) {
                        wait(false);
                    }
                });
        },
        [enabled],
    );
    useEffect(() => {
        void load(false);
    }, [load]);
    const check = useCallback(() => {
        wait(true);
        void load(true);
    }, [load]);
    const open = useCallback(
        () => void invoke("disk_settings").catch((err: unknown) => fail(String(err))),
        [],
    );
    return (
        <>
            <h2>{t("diskAccess")}</h2>
            <div className="setting gap-4">
                <span>
                    {t("diskAuto")}
                    <small>{t("diskHint")}</small>
                </span>
                <Button variant="outline" onClick={check} disabled={busy}>
                    <RefreshCw className={busy ? "animate-spin" : ""} />
                    {t("requestDisk")}
                </Button>
            </div>
            {paths.map((row) => {
                const Icon = icons[row.state];
                return (
                    <div className="setting gap-4" key={row.name}>
                        <span className="min-w-0 break-all">
                            {row.name}
                            <small>{row.path}</small>
                        </span>
                        <span className="flex items-center gap-2 whitespace-nowrap">
                            <Icon className={row.state === "accessible" ? "upgrade" : "muted"} />
                            {t(row.state === "absent" ? "folderAbsent" : row.state)}
                        </span>
                    </div>
                );
            })}
            <div className="setting gap-4">
                <span>
                    macOS<small>{t("diskPrivacy")}</small>
                </span>
                <Button variant="outline" onClick={open}>
                    <ExternalLink />
                    {t("filesFolders")}
                </Button>
            </div>
        </>
    );
}
