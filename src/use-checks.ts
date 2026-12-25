import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef } from "react";

import { version } from "../src-tauri/tauri.conf.json";
import { type Manager, managers } from "./components/managers";
import { applyPins, publishBackgroundInventory, readInventory } from "./global-inventory";
import { labels } from "./i18n";
import { publishIssue } from "./issues";
import { saved } from "./preferences";
import { due, newer } from "./schedule";
const opened = Date.now();
export function useChecks(
    paused: boolean,
    ids: Manager[],
    load: (catalog: boolean) => Promise<void>,
    catalog: boolean,
    report: (m: Manager, n: number) => void,
    lang: number,
    python?: string,
) {
    const last = useRef({
        appCheck: opened,
        catalogCheck: opened,
        packageCheck: opened,
    });
    const running = useRef(false);
    useEffect(() => {
        if (paused) {
            return undefined;
        }
        const controller = new AbortController();
        const tick = (focus: boolean) =>
            check(
                focus,
                controller.signal,
                last.current,
                running,
                ids,
                load,
                catalog,
                report,
                lang,
                python,
            );
        const onFocus = () => void tick(true);
        const timer = window.setInterval(() => void tick(false), 60000);
        window.addEventListener("focus", onFocus);
        return () => {
            controller.abort();
            window.clearInterval(timer);
            window.removeEventListener("focus", onFocus);
        };
    }, [paused, ids, load, catalog, report, lang, python]);
}
export async function check(
    focus: boolean,
    signal: AbortSignal,
    last: Record<"appCheck" | "catalogCheck" | "packageCheck", number>,
    running: { current: boolean },
    ids: Manager[],
    load: (catalog: boolean) => Promise<void>,
    catalog: boolean,
    report: (m: Manager, n: number) => void,
    lang: number,
    python?: string,
) {
    if (signal.aborted || running.current || navigator.onLine === false) {
        return;
    }
    const now = Date.now();
    const ready = (k: keyof typeof last) => due(saved(k), last[k], now, focus);
    running.current = true;
    try {
        if (ready("appCheck")) {
            const releases = await invoke<{ tag: string }[]>("release_notes", {
                repository: "Joynik/ToolAtlas",
            }).catch(() => null);
            if (!signal.aborted) {
                last.appCheck = Date.now();
                const tag = releases?.[0]?.tag;
                publishIssue(
                    "ToolAtlas · GitHub",
                    !releases
                        ? labels.offlineFeed[lang]
                        : tag && newer(tag, version)
                          ? labels.updates[lang] + " · " + tag
                          : "",
                );
            }
        }
        if (signal.aborted) {
            return;
        }
        const packages = ready("packageCheck");
        const refresh = ids.includes("brew") && ready("catalogCheck");
        if (packages) {
            for (const m of ids) {
                if (signal.aborted) {
                    return;
                }
                if (m === "brew" || m === "ollama" || m === "skills") {
                    continue;
                }
                // Serialize CLI reads to avoid launching every manager simultaneously.
                // eslint-disable-next-line no-await-in-loop
                const data = await readInventory(m, m === "pip" ? python : undefined, true).catch(
                    () => null,
                );
                if (signal.aborted) {
                    return;
                }
                const ok = data && !data.notice;
                publishIssue(
                    managers[m][0] + " · " + labels.updates[lang],
                    ok ? "" : labels.offlineFeed[lang],
                );
                if (ok && publishBackgroundInventory(m, m === "pip" ? python : undefined, data)) {
                    report(
                        m,
                        applyPins(m, data.items, saved("uvxPins"), saved("localHolds")).filter(
                            (p) => p.latest,
                        ).length,
                    );
                }
            }
        }
        if (signal.aborted) {
            return;
        }
        // Starting load sets the UI busy and disposes this effect. The dispatched load still completes.
        if (ids.includes("brew") && (refresh || packages)) {
            await load(refresh || catalog);
        }
        if (packages) {
            last.packageCheck = Date.now();
        }
        if (refresh) {
            last.catalogCheck = Date.now();
        }
    } finally {
        running.current = false;
    }
}
