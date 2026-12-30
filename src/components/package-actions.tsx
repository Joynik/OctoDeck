import { invoke } from "@tauri-apps/api/core";
import {
    BrushCleaning,
    Clock3,
    Download,
    Ellipsis,
    GitFork,
    History,
    Pin,
    PinOff,
    RefreshCw,
    SkipForward,
    Trash2,
} from "lucide-react";
import { Dialog } from "radix-ui";
import * as React from "react";
import { useCallback, useState } from "react";

import { installedVersion, key as packageKey, type Package } from "@/brew-package";
import { Button } from "@/components/ui/button";
import { labels } from "@/i18n";
import { dependencyIndex } from "@/package-status";
import { saved } from "@/preferences";

import type { Submit } from "./operation-queue";
import { DialogSurface } from "./ui/dialog";
import { DropdownMenu, DropdownMenuItem as Entry, DropdownMenuLabel } from "./ui/dropdown-menu";
import { UpdateEye } from "./update-eye";

type Item = Package;
type Props = {
    placement?: "menu" | "primary" | "shortcuts";
    item: Item;
    installed: Item[];
    excluded: boolean;
    choose: (p: Item, source: boolean) => void;
    toggleExclude: (p: Item, mode?: "version" | "week") => void;
    execute: (p: Item) => void;
    lang: number;
    busy: boolean;
    canSubmit: boolean;
    submit: Submit;
    setBusy: (state: "updating" | null) => void;
    load: (withCatalog: boolean, failure?: string) => Promise<void>;
    catalog: boolean;
};
type Action = "pin" | "unpin" | "reinstall" | "uninstall" | "purge";

export function PackageActions({
    placement,
    item,
    excluded,
    toggleExclude,
    choose,
    execute,
    installed,
    lang,
    busy,
    canSubmit,
    submit,
    setBusy,
    load,
    catalog,
}: Props) {
    const [plan, setPlan] = useState<{ action: Action; text: string } | null>(null);
    const purge = plan?.action === "purge";
    const [preparing, setPreparing] = useState(false);
    const [confirmReinstall, setConfirmReinstall] = useState(false);
    const t = (key: keyof typeof labels) => labels[key][lang];
    const { id, cask, pinned, current, name, tap } = item;
    const dependents = dependencyIndex(installed).reverse.get(packageKey(item)) ?? [];
    const cancel = useCallback(() => {
        setPlan(null);
        setConfirmReinstall(false);
    }, []);
    const act = useCallback(
        async (action: Action, confirmed: string | null) => {
            if (!canSubmit) {
                return;
            }
            const preview = (action === "uninstall" || action === "purge") && confirmed === null;
            const request = () =>
                invoke<string | null>("manage", {
                    id,
                    cask,
                    action,
                    confirmed,
                    expected: current,
                });
            if (preview) {
                if (busy) {
                    return;
                }
                setPreparing(true);
                setBusy("updating");
                try {
                    const result = await request();
                    if (result !== null) {
                        setPlan({ action, text: result });
                    }
                    setBusy(null);
                } catch (e) {
                    await load(catalog, String(e) || "error");
                } finally {
                    setPreparing(false);
                }
                return;
            }
            cancel();
            const label =
                action === "purge"
                    ? cask
                        ? "purgeCask"
                        : "purgeFormula"
                    : action === "uninstall"
                      ? "remove"
                      : action;
            submit({
                manager: "brew",
                intents: [
                    {
                        id,
                        cask,
                        current,
                        source: tap,
                        op: action === "uninstall" ? "remove" : "manual",
                    },
                ],
                guard: action === "uninstall" || action === "purge" ? "removal" : undefined,
                keys: [String(cask) + ":" + id],
                title: labels[label][lang] + " · " + name,
                run: async () => {
                    try {
                        await request();
                    } finally {
                        await load(catalog);
                    }
                },
            });
        },
        [
            busy,
            canSubmit,
            submit,
            cancel,
            cask,
            catalog,
            id,
            current,
            name,
            tap,
            lang,
            load,
            setBusy,
        ],
    );
    const versions = useCallback(() => choose(item, false), [choose, item]);
    const sources = useCallback(() => choose(item, true), [choose, item]);
    const skip = useCallback(() => toggleExclude(item, "version"), [toggleExclude, item]);
    const delay = useCallback(() => toggleExclude(item, "week"), [toggleExclude, item]);
    const togglePin = useCallback(() => act(pinned ? "unpin" : "pin", null), [act, pinned]);
    const previewRemoval = useCallback(() => act("uninstall", null), [act]);
    const previewPurge = useCallback(() => act("purge", null), [act]);
    const remove = useCallback(() => plan && act(plan.action, plan.text), [act, plan]);
    const askReinstall = useCallback(() => setConfirmReinstall(true), []);
    // The native reinstall guard checks the original, unfiltered catalog target.
    const reinstallTarget = item.possible_update || item.ignoredBuildUpdate ? item.latest : null;
    const reinstall = useCallback(() => act("reinstall", reinstallTarget), [act, reinstallTarget]);
    const change = useCallback(() => execute(item), [execute, item]);
    const exclude = useCallback(() => toggleExclude(item), [toggleExclude, item]);
    const close = useCallback(
        (open: boolean) => {
            if (!open) {
                cancel();
            }
        },
        [cancel],
    );
    return (
        <>
            {placement === "shortcuts" && current && (
                <>
                    <Button
                        size="icon"
                        variant="ghost"
                        disabled={!canSubmit}
                        onClick={togglePin}
                        title={t(pinned ? "unpin" : "pin")}
                    >
                        {pinned ? <PinOff /> : <Pin />}
                    </Button>
                    {!pinned && (
                        <Button
                            size="icon"
                            variant="ghost"
                            disabled={busy || !!dependents.length || preparing}
                            onClick={previewRemoval}
                            title={t("remove")}
                        >
                            <Trash2 className="danger" />
                        </Button>
                    )}
                </>
            )}
            {placement === "primary" ? (
                <Button disabled={!canSubmit || busy} onClick={askReinstall}>
                    <RefreshCw />
                    {t("reinstall")}
                </Button>
            ) : (
                <DropdownMenu label={t("actions") + " · " + item.name} icon={Ellipsis}>
                    <DropdownMenuLabel>
                        {item.name} · {t(cask ? "cask" : "formula")}
                    </DropdownMenuLabel>
                    {(!item.current || (item.outdated && !pinned && !excluded)) && (
                        <Entry disabled={!canSubmit} onSelect={change}>
                            <Download />
                            {t(
                                !item.current
                                    ? "install"
                                    : cask && saved("caskReinstall") === 1
                                      ? "reinstall"
                                      : "upgrade",
                            )}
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
                            {item.outdated && !pinned && !excluded && (
                                <>
                                    {item.latest && (
                                        <Entry onSelect={skip} disabled={!canSubmit}>
                                            <SkipForward />
                                            {t("skipVersion")} · {item.latest}
                                        </Entry>
                                    )}
                                    <Entry onSelect={delay} disabled={!canSubmit}>
                                        <Clock3 />
                                        {t("deferWeek")}
                                    </Entry>
                                </>
                            )}
                            <Entry onSelect={togglePin} disabled={!canSubmit}>
                                {pinned ? <PinOff /> : <Pin />}
                                {t(pinned ? "unpin" : "pin")}
                            </Entry>
                            {!pinned && (
                                <>
                                    <Entry onSelect={askReinstall} disabled={!canSubmit}>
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
            )}
            <Dialog.Root open={plan !== null || confirmReinstall} onOpenChange={close}>
                <DialogSurface>
                    <Dialog.Title>
                        {t(confirmReinstall ? "reinstallQuestion" : "removeQuestion")}
                    </Dialog.Title>
                    <Dialog.Description>
                        {id} · {t(cask ? "cask" : "formula")} · {item.current}
                    </Dialog.Description>
                    {confirmReinstall ? (
                        <>
                            {item.possible_update && (
                                <>
                                    <strong>
                                        {installedVersion(item)} → {item.latest}
                                    </strong>
                                    <p>{t("possibleRisk")}</p>
                                    <code>brew reinstall --cask {item.id}</code>
                                </>
                            )}
                            <p>{t("reinstallNote")}</p>
                        </>
                    ) : (
                        <>
                            {purge && <p className="danger">{t(cask ? "zapNote" : "forceNote")}</p>}
                            <p>{t("removeNote")}</p>
                            <pre>
                                {plan?.text ||
                                    "brew uninstall " + (cask ? "--cask " : "--formula ") + id}
                            </pre>
                        </>
                    )}
                    <Button
                        disabled={!canSubmit}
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
                    <Button variant="outline" onClick={cancel}>
                        {t("cancel")}
                    </Button>
                </DialogSurface>
            </Dialog.Root>
        </>
    );
}
