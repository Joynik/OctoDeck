import * as React from "react";

import type { Entry } from "@/global-inventory";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";
import { saved } from "@/preferences";
import { type Preview, previewUpgrades, upgradeJobs } from "@/update-plans";

import type { Manager } from "./managers";
import { managers } from "./managers";
import type { Submit } from "./operation-queue";
import { ReviewDialog } from "./ui/dialog";
import { PackageLine, PackageTable, PageControls, SelectionBar } from "./ui/selection";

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
    const candidates = React.useMemo(
        () =>
            rows
                .map(resolve)
                .filter(
                    (p) =>
                        p.latest && !p.pinned && (manager === "mas" || (p.managed && p.upgradable)),
                ),
        [rows, resolve, manager],
    );
    const eligible = React.useMemo(
        () => candidates.filter((p) => !reserved.has(jobKey(p.id))),
        [candidates, reserved, jobKey],
    );
    const toggle = React.useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
        const id = e.currentTarget.value;
        pick((prev) => (prev.includes(id) ? prev.filter((k) => k !== id) : [...prev, id]));
        set([]);
    }, []);
    const keys = React.useMemo(() => new Set(ids), [ids]);
    const selected = React.useMemo(() => eligible.filter((p) => keys.has(p.id)), [eligible, keys]);
    const ready =
        !!plans.length &&
        plans.length === selected.length &&
        plans.every(
            ({ item }, i) =>
                item.id === selected[i].id &&
                item.current === selected[i].current &&
                item.latest === selected[i].latest,
        );
    const [trigger, anchor] = React.useState<HTMLButtonElement>();
    const [cursor, move] = React.useState(0);
    const [expanded, expand] = React.useState(false);
    const reveal = React.useCallback(
        (e: React.SyntheticEvent<HTMLDetailsElement>) => expand(e.currentTarget.open),
        [],
    );
    const size = 50;
    const page = Math.min(cursor, Math.max(0, Math.ceil(candidates.length / size) - 1));
    const visible = candidates.slice(page * size, (page + 1) * size);
    const cancel = React.useCallback(() => set([]), []);
    const clear = React.useCallback(() => {
        pick([]);
        cancel();
    }, [cancel]);
    if (plans.length && !ready) {
        set([]);
    }
    const review = React.useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            anchor(event.currentTarget);
            wait(true);
            fail("");
            void previewUpgrades(manager, python, selected)
                .then(set)
                .catch((err) => fail(String(err)))
                .finally(() => wait(false));
        },
        [manager, python, selected],
    );
    const run = React.useCallback(() => {
        if (ready && !disabled) {
            submit(upgradeJobs(manager, python, plans, invalidate));
            clear();
        }
    }, [ready, disabled, clear, manager, python, plans, submit, invalidate]);
    const all = React.useCallback(() => pick(eligible.map((p) => p.id)), [eligible]);
    if (!candidates.length) {
        return null;
    }
    return (
        <details className="my-2" onToggle={reveal}>
            <summary>
                {t("upgradeSelected")} · {selected.length}
            </summary>
            {expanded && (
                <>
                    <PackageTable
                        lang={lang}
                        selectLabel={t("pickAll")}
                        disabled={busy || !eligible.length}
                        checked={
                            !selected.length
                                ? false
                                : selected.length === eligible.length
                                  ? true
                                  : "indeterminate"
                        }
                        onToggle={selected.length === eligible.length ? clear : all}
                    >
                        {visible.map((p) => (
                            <PackageLine
                                key={p.id}
                                id={p.id}
                                disabled={busy || reserved.has(jobKey(p.id))}
                                onToggle={toggle}
                                checked={!reserved.has(jobKey(p.id)) && keys.has(p.id)}
                                name={p.name}
                                source={managers[manager][0]}
                                manager={manager}
                                original={!saved("managerIcons")}
                                current={p.current}
                                latest={p.latest}
                            />
                        ))}
                    </PackageTable>
                    <PageControls
                        total={candidates.length}
                        page={page}
                        change={move}
                        lang={lang}
                        size={size}
                    />
                    <SelectionBar
                        count={selected.length}
                        outside={
                            selected.length -
                            visible.filter((p) => keys.has(p.id) && !reserved.has(jobKey(p.id)))
                                .length
                        }
                        lang={lang}
                        disabled={busy || disabled}
                        clear={clear}
                        review={review}
                        action={t(busy ? "checking" : "planCheck")}
                    />
                </>
            )}
            {ready && (
                <ReviewDialog
                    title={t("planCheck") + " · " + selected.length}
                    description={t("planScope")}
                    lang={lang}
                    trigger={trigger}
                    cancel={cancel}
                    confirm={run}
                    disabled={disabled}
                >
                    {plans.map((p) => (
                        <div key={p.item.id}>
                            <strong>
                                {p.item.name} · {p.item.current} → {p.item.latest}
                            </strong>
                            <pre>{p.command}</pre>
                        </div>
                    ))}
                </ReviewDialog>
            )}
        </details>
    );
}
