import { invoke } from "@tauri-apps/api/core";
import * as React from "react";
import { useCallback } from "react";

import { key, type Package } from "./brew-package";
import type { Submit } from "./components/operation-queue";
import { useIssue } from "./issues";
import { saved } from "./preferences";

export type Outcome = [string, boolean, string | null];
export function brewTargets(rows: Package[]) {
    return rows.map((p) => [p.id, p.cask, p.current, p.latest]);
}
export function previewBrew(rows: Package[], reinstall: boolean) {
    return invoke<string[]>("preview_brew_upgrades", { ids: brewTargets(rows), reinstall });
}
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
    const reinstall = saved("caskReinstall") === 1;
    const [plan, setPlan] = React.useState<{
        rows: Package[];
        reinstall: boolean;
        lines: string[];
    }>();
    const [error, fail] = React.useState("");
    useIssue(title, error);
    if ((!chosen.length || busy || (plan && plan.rows !== chosen)) && (plan || error)) {
        setPlan(undefined);
        fail("");
    }
    React.useEffect(() => {
        let active = true;
        if (chosen.length && !busy) {
            void previewBrew(chosen, reinstall)
                .then((lines) => {
                    if (active) {
                        fail("");
                        setPlan({ rows: chosen, reinstall, lines: lines ?? [] });
                    }
                    return undefined;
                })
                .catch((e) => {
                    if (active) {
                        fail(String(e));
                    }
                });
        }
        return () => {
            active = false;
        };
    }, [chosen, reinstall, busy]);
    const lines = plan?.rows === chosen && plan.reinstall === reinstall ? plan.lines : undefined;
    const upgradeSelected = useCallback(() => {
        if (busy || !chosen.length || !lines) {
            return;
        }
        submit({
            manager: "brew",
            guard: "batch",
            intents: chosen.map((p) => ({
                op: "upgrade",
                id: p.id,
                cask: p.cask,
                current: p.current,
                latest: p.latest,
                source: p.tap,
            })),
            keys: chosen.map(key),
            title: title + " · " + chosen.map((p) => p.name).join(", "),
            run: async (record) => {
                report([]);
                let failure = "";
                let failed = false;
                try {
                    const results = await invoke<Outcome[]>("upgrade_selected", {
                        reinstall,
                        ids: brewTargets(chosen),
                        confirmed: lines,
                    });
                    record?.(results);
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
    }, [busy, chosen, submit, title, catalog, report, load, lines, reinstall]);
    return { chooseAll, upgradeSelected, lines };
}
