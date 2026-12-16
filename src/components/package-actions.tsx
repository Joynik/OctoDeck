import { invoke } from "@tauri-apps/api/core";
import {
    BrushCleaning,
    Download,
    Ellipsis,
    Eye,
    GitFork,
    History,
    Pin,
    RefreshCw,
    Trash2,
} from "lucide-react";
import { Dialog } from "radix-ui";
import * as React from "react";
import { useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import { labels } from "@/i18n";
import type { Package } from "@/main";

import { DropdownMenu, DropdownMenuItem as Entry, DropdownMenuLabel } from "./ui/dropdown-menu";

export function UpdateEye({ excluded, lang }: { excluded: boolean; lang?: number }) {
    const icon = <Eye className={excluded ? "danger" : "good"} aria-hidden="true" />;
    if (lang === undefined) {
        return icon;
    }
    const label = labels[excluded ? "updatesExcluded" : "updatesIncluded"][lang];
    return (
        <span className="update-eye" title={label}>
            {icon}
            <span className="sr-only">{label}</span>
        </span>
    );
}

type Item = Package;
type Props = {
    item: Item;
    installed: Item[];
    excluded: boolean;
    choose: (p: Item, source: boolean) => void;
    toggleExclude: (p: Item) => void;
    execute: (p: Item) => void;
    lang: number;
    busy: boolean;
    setBusy: (state: "updating" | null) => void;
    load: (withCatalog: boolean, failure?: string) => Promise<void>;
    catalog: boolean;
};
type Action = "pin" | "unpin" | "reinstall" | "uninstall" | "purge";

export function PackageActions({
    item,
    excluded,
    toggleExclude,
    choose,
    execute,
    installed,
    lang,
    busy,
    setBusy,
    load,
    catalog,
}: Props) {
    const [plan, setPlan] = useState<{ action: Action; text: string } | null>(null);
    const purge = plan?.action === "purge";
    const [preparing, setPreparing] = useState(false);
    const [confirmReinstall, setConfirmReinstall] = useState(false);
    const t = (key: keyof typeof labels) => labels[key][lang];
    const { id, cask, pinned } = item;
    const dependents = installed.filter((p) =>
        p.dependencies.some(([name, kind]) => kind === cask && name === id),
    );
    const cancel = useCallback(() => {
        setPlan(null);
        setConfirmReinstall(false);
    }, []);
    const act = useCallback(
        async (action: Action, confirmed: string | null) => {
            if (busy) {
                return;
            }
            const preview = (action === "uninstall" || action === "purge") && confirmed === null;
            setPreparing(preview);
            setBusy("updating");
            let failure = "";
            try {
                const result = await invoke<string | null>("manage", {
                    id,
                    cask,
                    action,
                    confirmed,
                });
                if (preview && result !== null) {
                    setPlan({ action, text: result });
                    setPreparing(false);
                    setBusy(null);
                    return;
                }
            } catch (e) {
                failure = String(e) || "error";
            }
            setPreparing(false);
            cancel();
            await load(catalog, failure);
        },
        [busy, cancel, cask, catalog, id, load, setBusy],
    );
    const versions = useCallback(() => choose(item, false), [choose, item]);
    const sources = useCallback(() => choose(item, true), [choose, item]);
    const togglePin = useCallback(() => act(pinned ? "unpin" : "pin", null), [act, pinned]);
    const previewRemoval = useCallback(() => act("uninstall", null), [act]);
    const previewPurge = useCallback(() => act("purge", null), [act]);
    const remove = useCallback(() => plan && act(plan.action, plan.text), [act, plan]);
    const askReinstall = useCallback(() => setConfirmReinstall(true), []);
    const reinstall = useCallback(() => act("reinstall", null), [act]);
    const change = useCallback(() => execute(item), [execute, item]);
    const exclude = useCallback(() => toggleExclude(item), [toggleExclude, item]);
    const close = useCallback(
        (open: boolean) => {
            if (!open && !busy) {
                cancel();
            }
        },
        [busy, cancel],
    );
    return (
        <>
            <DropdownMenu label={t("actions") + " · " + item.name} icon={Ellipsis}>
                <DropdownMenuLabel>
                    {item.name} · {t(cask ? "cask" : "formula")}
                </DropdownMenuLabel>
                {(!item.current || (item.outdated && !pinned && !excluded)) && (
                    <Entry disabled={busy} onSelect={change}>
                        <Download />
                        {t(item.current ? "upgrade" : "install")}
                    </Entry>
                )}
                <Entry disabled={busy || pinned} onSelect={versions}>
                    <History />
                    {t("selectVersion")}
                </Entry>
                {item.current && (
                    <Entry disabled={busy || pinned} onSelect={sources}>
                        <GitFork />
                        {t("switchSource")}
                    </Entry>
                )}
                {item.current && (
                    <>
                        <Entry onSelect={exclude} disabled={busy}>
                            <UpdateEye excluded={excluded} />
                            {t(excluded ? "include" : "exclude")}
                        </Entry>
                        <Entry onSelect={togglePin} disabled={busy}>
                            <Pin />
                            {t(pinned ? "unpin" : "pin")}
                        </Entry>
                        {!pinned && (
                            <>
                                <Entry onSelect={askReinstall} disabled={busy}>
                                    <RefreshCw />
                                    {t("reinstall")}
                                </Entry>
                                <Entry
                                    className="danger"
                                    onSelect={previewRemoval}
                                    disabled={busy || !!dependents.length}
                                >
                                    <Trash2 />
                                    {t(preparing ? "checking" : "remove")}
                                </Entry>
                                <Entry
                                    className="danger"
                                    onSelect={previewPurge}
                                    disabled={busy || !!dependents.length}
                                >
                                    <BrushCleaning />
                                    {t(cask ? "purgeCask" : "purgeFormula")}
                                </Entry>
                                {!!dependents.length && <small>{t("required")}</small>}
                            </>
                        )}
                    </>
                )}
            </DropdownMenu>
            <Dialog.Root open={plan !== null || confirmReinstall} onOpenChange={close}>
                <Dialog.Portal>
                    <Dialog.Overlay className="veil" />
                    <Dialog.Content className="confirmation modal">
                        <Dialog.Title>
                            {t(confirmReinstall ? "reinstallQuestion" : "removeQuestion")}
                        </Dialog.Title>
                        <Dialog.Description>
                            {id} · {t(cask ? "cask" : "formula")} · {item.current}
                        </Dialog.Description>
                        {confirmReinstall ? (
                            <p>{t("reinstallNote")}</p>
                        ) : (
                            <>
                                {purge && (
                                    <p className="danger">{t(cask ? "zapNote" : "forceNote")}</p>
                                )}
                                <p>{t("removeNote")}</p>
                                <pre>
                                    {plan?.text ||
                                        "brew uninstall " + (cask ? "--cask " : "--formula ") + id}
                                </pre>
                            </>
                        )}
                        <Button
                            disabled={busy}
                            variant={confirmReinstall ? "default" : "destructive"}
                            onClick={confirmReinstall ? reinstall : remove}
                        >
                            {t(
                                confirmReinstall
                                    ? "reinstall"
                                    : purge
                                      ? cask
                                          ? "purgeCask"
                                          : "purgeFormula"
                                      : "remove",
                            )}
                        </Button>
                        <Button disabled={busy} variant="outline" onClick={cancel}>
                            {t("cancel")}
                        </Button>
                    </Dialog.Content>
                </Dialog.Portal>
            </Dialog.Root>
        </>
    );
}
