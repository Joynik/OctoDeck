import { invoke } from "@tauri-apps/api/core";
import * as React from "react";
import { useEffect, useState } from "react";

import { labels } from "@/i18n";
export const tools = [
    "taps",
    "services",
    "adopt",
    "bundle",
    "clean",
    "diagnostics",
    "history",
] as const;
export type RecordEntry = {
    id: number;
    time: number;
    command: string;
    state: "done" | "failed" | "running" | "interrupted";
};
export type Activity = [RecordEntry[], string | null, string[], [number, number] | null];
export const hasConsole = (page: string) => ["bundle", "clean", "diagnostics"].includes(page);

export function Console({ lang, busy }: { lang: number; busy: boolean }) {
    const [activity, update] = useState<Activity>();
    useEffect(() => {
        if (!busy) {
            return undefined;
        }
        let mounted = true;
        const poll = () =>
            invoke<Activity>("activity")
                .then((data) => mounted && update(data))
                .catch(() => false);
        void poll();
        const timer = setInterval(poll, 500);
        return () => {
            mounted = false;
            clearInterval(timer);
        };
    }, [busy]);
    if (!busy || !activity || (!activity[1] && !activity[3])) {
        return null;
    }
    return (
        <div className="console">
            <output>
                {activity[3] && (
                    <b>
                        {activity[3][0]} / {activity[3][1]} ·{" "}
                    </b>
                )}
                {activity[1] ?? labels.loading[lang]}
            </output>
            <details>
                <summary>{labels.console[lang]}</summary>
                <pre>{activity[2].slice(-30).join("\n")}</pre>
            </details>
        </div>
    );
}
