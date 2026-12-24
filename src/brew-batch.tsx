import { invoke } from "@tauri-apps/api/core";
import * as React from "react";
import { useCallback } from "react";

import { key, type Package } from "./brew-package";
import type { Submit } from "./components/operation-queue";
import { saved } from "./preferences";

export type Outcome = [string, boolean, string | null];
export function useBatch(
    eligible: Package[],
    chosen: Package[],
    pick: React.Dispatch<React.SetStateAction<string[]>>,
    busy: boolean,
    submit: Submit,
    title: string,
    catalog: boolean,
    report: (outcomes: Outcome[]) => void,
    load: (catalog: boolean, failure: string) => Promise<void>,
) {
    const chooseAll = useCallback(() => {
        pick((prev) => [...new Set([...prev, ...eligible.map(key)])]);
    }, [eligible, pick]);
    const upgradeSelected = useCallback(() => {
        if (busy || !chosen.length) {
            return;
        }
        const reinstall = saved("caskReinstall") === 1;
        submit({
            manager: "brew",
            guard: "batch",
            keys: chosen.map(key),
            title: title + " · " + chosen.map((p) => p.name).join(", "),
            run: async () => {
                report([]);
                let failure = "";
                let failed = false;
                try {
                    const results = await invoke<Outcome[]>("upgrade_selected", {
                        reinstall,
                        ids: chosen.map((p) => [p.id, p.cask, p.current, p.latest]),
                    });
                    report(results);
                    failed = results.some((r) => r[2] !== null);
                } catch (e) {
                    failure = String(e) || "error";
                }
                await load(catalog, failure);
                if (failure || failed) {
                    throw new Error(failure || "error");
                }
            },
        });
    }, [busy, chosen, submit, title, catalog, report, load]);
    return { chooseAll, upgradeSelected };
}
