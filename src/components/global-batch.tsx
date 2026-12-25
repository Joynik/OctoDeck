import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { type Entry, forgetInventory } from "@/global-inventory";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";

import type { Manager } from "./managers";
import type { Submit } from "./operation-queue";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
type Preview = { item: Entry; command: string };
export function GlobalBatch({
    rows,
    resolve,
    lang,
    manager,
    python,
    submit,
    invalidate,
    jobKey,
    reserved,
    disabled,
}: {
    rows: Entry[];
    resolve: (p: Entry) => Entry;
    lang: number;
    manager: Manager;
    python?: string;
    submit: Submit;
    invalidate: (m: Manager) => void;
    jobKey: (id: string) => string;
    reserved: Set<string>;
    disabled: boolean;
}) {
    const [ids, pick] = React.useState<string[]>([]);
    const [plans, set] = React.useState<Preview[]>([]);
    const [error, fail] = React.useState("");
    const [busy, wait] = React.useState(false);
    const t = (key: keyof typeof labels) => labels[key][lang];
    useIssue(t("upgradeSelected") + " · " + manager, error);
    const eligible = React.useMemo(
        () =>
            rows
                .map(resolve)
                .filter(
                    (p) =>
                        p.latest &&
                        !p.pinned &&
                        !reserved.has(jobKey(p.id)) &&
                        (manager === "mas" || (p.managed && p.upgradable)),
                ),
        [rows, resolve, manager, reserved, jobKey],
    );
    const toggle = React.useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
        const id = e.currentTarget.value;
        pick((prev) => (prev.includes(id) ? prev.filter((k) => k !== id) : [...prev, id]));
        set([]);
    }, []);
    const selected = React.useMemo(
        () => eligible.filter((p) => ids.includes(p.id)),
        [eligible, ids],
    );
    const ready =
        !!plans.length &&
        plans.length === selected.length &&
        plans.every(
            ({ item }, i) =>
                item.id === selected[i].id &&
                item.current === selected[i].current &&
                item.latest === selected[i].latest,
        );
    const execute = React.useCallback(
        async (item: Entry, command: string) => {
            await invoke("global_action", {
                manager,
                python,
                id: item.id,
                versions: [item.current, item.latest],
                op: "upgrade",
                confirmed: command,
            }).finally(() => {
                forgetInventory(manager, manager === "pip" ? python : undefined);
                invalidate(manager);
            });
        },
        [manager, python, invalidate],
    );
    const run = React.useCallback(async () => {
        if (!ready) {
            wait(true);
            fail("");
            try {
                const batch: Preview[] = [];
                for (const item of selected) {
                    // Build plans serially to avoid competing for the same manager lock.
                    // eslint-disable-next-line no-await-in-loop
                    const command = await invoke<string>("global_action", {
                        manager,
                        python,
                        id: item.id,
                        op: "upgrade",
                        confirmed: null,
                    });
                    batch.push({ item, command });
                }
                set(batch);
            } catch (e) {
                fail(String(e));
            } finally {
                wait(false);
            }
            return;
        }
        const group = {};
        submit(
            plans.map(({ item, command }) => ({
                manager,
                group,
                snapshotPython: python,
                guard: "globalBatch" as const,
                title: command,
                keys: [jobKey(item.id)],
                run: () => execute(item, command),
            })),
        );
        set([]);
        pick([]);
    }, [ready, selected, manager, python, plans, submit, jobKey, execute]);
    if (!eligible.length) {
        return null;
    }
    return (
        <details className="my-2">
            <summary>
                {t("upgradeSelected")} · {selected.length}
            </summary>
            <div className="max-h-48 overflow-auto">
                {eligible.map((p) => (
                    <label key={p.id} className="flex items-center gap-3 py-1">
                        <Checkbox
                            disabled={busy}
                            value={p.id}
                            onClick={toggle}
                            checked={ids.includes(p.id)}
                        />
                        {p.name} · {p.current} → {p.latest}
                    </label>
                ))}
            </div>
            {ready && <pre>{plans.map((p) => p.command).join("\n")}</pre>}
            <Button disabled={!selected.length || busy || disabled} onClick={run}>
                {t(busy ? "checking" : ready ? "confirm" : "preview")}
            </Button>
        </details>
    );
}
