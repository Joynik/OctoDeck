import { invoke } from "@tauri-apps/api/core";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { parseServices, parseTaps } from "@/brew-data";
import type { Tap } from "@/brew-package";
import { type Activity, hasConsole, type RecordEntry, type tools } from "@/operation-types";

export type Page = (typeof tools)[number];
export type Service = {
    name: string;
    status: string;
    file?: string;
    log_path?: string;
    error_log_path?: string;
    user?: string;
    exit_code?: number;
};
export const request = (
    tool: string,
    input = "",
    confirmed: string | null = null,
    trace: string | null = null,
) => invoke<string>("tool", { tool, input, confirmed, trace });
export function useToolRows(
    page: Page,
    busy: boolean,
    taps: Tap[] | null,
    setTaps: (rows: Tap[] | null) => void,
    setError: (error: string) => void,
) {
    const [services, setServices] = useState<Service[]>([]);
    const [apps, setApps] = useState<string[]>([]);
    const [history, setHistory] = useState<RecordEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [epoch, setEpoch] = useState(0);
    const reload = useCallback(() => setEpoch((v) => v + 1), []);
    const readEpoch = React.useRef(-1);
    useEffect(() => {
        if (
            busy ||
            hasConsole(page) ||
            (page === "taps" ? taps !== null : readEpoch.current === epoch)
        ) {
            return undefined;
        }
        let active = true;
        async function read() {
            if (page === "services") {
                const rows: Service[] = parseServices(await request("services"));
                if (active) {
                    setServices(rows);
                }
            }
            if (page === "taps") {
                const list = await request("taps");
                if (active) {
                    setLoading(false);
                    setTaps(parseTaps(list));
                }
            }
            if (page === "adopt") {
                const paths = await invoke<string[]>("applications");
                if (active) {
                    setApps(paths);
                }
            }
            if (page === "history") {
                const [entries] = await invoke<Activity>("activity");
                if (active) {
                    setHistory(entries);
                }
            }
        }
        const timer = setTimeout(
            () => {
                setLoading(true);
                void read()
                    .then(() => {
                        if (active) {
                            readEpoch.current = epoch;
                        }
                        return undefined;
                    })
                    .catch((err) => active && setError(String(err)))
                    .finally(() => {
                        if (active) {
                            setLoading(false);
                        }
                    });
            },
            epoch === 0 ? 0 : 50,
        );
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [page, epoch, busy, taps, setTaps, setError]);
    return { services, apps, history, loading, reload };
}
