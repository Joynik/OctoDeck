import {
    CircleArrowUp,
    Ellipsis,
    ExternalLink,
    Info,
    PackagePlus,
    Pin,
    PinOff,
    RefreshCw,
    Trash2,
} from "lucide-react";
import * as React from "react";
import { useCallback } from "react";

import type { Entry } from "@/global-inventory";
import { labels } from "@/i18n";

import { type Locale, type Manager, managers } from "./managers";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuLabel } from "./ui/dropdown-menu";
import { PackageTools } from "./ui/package-tools";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "./ui/select";
export type Operation = "pin" | "unpin" | "install" | "upgrade" | "remove" | "check";
export type RunAction = (
    op: Operation | "open" | "details",
    id: string,
    focus: string,
) => Promise<void>;
export function PackageControls({
    entry,
    focus,
    manager,
    installed,
    disabled,
    lang,
    run,
    checkUpdates,
    children,
    checked,
    checking,
    menu = false,
}: Locale & {
    entry: Entry;
    focus: string;
    manager: Manager;
    installed: boolean;
    disabled: boolean;
    run: RunAction;
    checkUpdates?: () => void;
    children?: React.ReactNode;
    checked?: boolean;
    checking?: boolean;
    menu?: boolean;
}) {
    const t = (key: keyof typeof labels) => labels[key][lang];
    const { id, name, pinned, upgradable } = entry;
    const managed = manager !== "bunx" && entry.managed;
    const npx = manager === "npx";
    const uvx = manager === "uvx";
    const store = manager === "mas";
    const ollama = manager === "ollama";
    const act = useCallback(
        (e: React.MouseEvent<HTMLElement>) => {
            const op = e.currentTarget.dataset.op;
            if (
                op === "details" ||
                op === "open" ||
                op === "install" ||
                op === "upgrade" ||
                op === "remove" ||
                op === "pin" ||
                op === "unpin"
            ) {
                void run(op, id, focus);
            }
        },
        [run, id, focus],
    );
    const actions: { op: Parameters<RunAction>[0]; label: string; icon: typeof Info }[] = [];
    if (store) {
        if (!installed) {
            actions.push({ op: "install", label: t("install"), icon: PackagePlus });
        } else if (entry.latest && !pinned) {
            actions.push({ op: "upgrade", label: t("upgrade"), icon: CircleArrowUp });
        }
        actions.push({ op: "open", label: "App Store", icon: ExternalLink });
    } else if (managed && !installed) {
        actions.push({
            op: "install",
            label: t(ollama ? "downloadModel" : npx || uvx ? "cacheAdd" : "install"),
            icon: PackagePlus,
        });
    } else if (managed) {
        if (upgradable && !pinned && (manager !== "android" || entry.latest)) {
            actions.push({
                op: "upgrade",
                label: t(
                    ollama
                        ? "pullModel"
                        : manager === "mise"
                          ? "miseUpgrade"
                          : npx || uvx
                            ? "refreshCache"
                            : "upgrade",
                ),
                icon: CircleArrowUp,
            });
        }
        if (npx || uvx) {
            actions.push({
                op: pinned ? "unpin" : "pin",
                label: t(pinned ? "unpin" : "pin"),
                icon: pinned ? PinOff : Pin,
            });
        }
        if (!entry.protected) {
            actions.push({
                op: "remove",
                label: t(
                    ollama ? "removeModel" : uvx ? "cleanDownloads" : npx ? "evict" : "remove",
                ),
                icon: Trash2,
            });
        }
    }
    if (installed && entry.current && !npx && !uvx && (!pinned || entry.held)) {
        actions.push({
            op: entry.held ? "unpin" : "pin",
            label: t(entry.held ? "releaseHold" : "hold"),
            icon: entry.held ? PinOff : Pin,
        });
    }
    if (menu) {
        return (
            <DropdownMenu label={t("actions") + " · " + name} icon={Ellipsis}>
                <DropdownMenuLabel>
                    {name} · {entry.current || managers[manager][0]}
                </DropdownMenuLabel>
                <DropdownMenuItem disabled={disabled} data-op="details" onClick={act}>
                    <Info />
                    {t("details")}
                </DropdownMenuItem>
                {actions.map(({ op, label, icon: Icon }) => (
                    <DropdownMenuItem key={op} disabled={disabled} data-op={op} onClick={act}>
                        <Icon className={op === "remove" ? "danger" : undefined} />
                        {label}
                    </DropdownMenuItem>
                ))}
            </DropdownMenu>
        );
    }
    const primary = actions.find((action) => action.op === "install" || action.op === "upgrade");
    const canCheck =
        installed &&
        !pinned &&
        (store || (managed && (manager === "android" || manager === "mise"))) &&
        checkUpdates;
    const secondary = actions
        .filter((action) => action !== primary)
        .toSorted((a, b) => Number(a.op === "remove") - Number(b.op === "remove"));
    const actionButton = ({ op, label, icon: Icon }: (typeof actions)[number]) => (
        <Button
            key={op}
            data-op={op}
            value={op}
            size={op === primary?.op ? "default" : "icon"}
            variant={op === primary?.op ? "default" : "ghost"}
            title={label}
            aria-label={label}
            onClick={act}
            disabled={disabled}
        >
            <Icon className={op === "remove" ? "danger" : undefined} />
            {op === primary?.op && label}
        </Button>
    );
    const mainAction = primary ? (
        actionButton(primary)
    ) : canCheck ? (
        <Button variant="outline" disabled={disabled || checking} onClick={canCheck}>
            <RefreshCw />
            {t(checking ? "checking" : checked ? "checkAgain" : "checkGlobal")}
        </Button>
    ) : (
        <span
            className="action-status"
            title={
                pinned
                    ? t(
                          entry.held || uvx
                              ? "heldHint"
                              : manager === "mise"
                                ? "miseExactHint"
                                : npx && managed
                                  ? "canUnpin"
                                  : "nativePin",
                      )
                    : undefined
            }
        >
            {pinned
                ? t("protectedVersion") +
                  " " +
                  (entry.held || uvx ? "OctoDeck" : managers[manager][0])
                : t(
                      actions.some((action) => action.op === "remove")
                          ? "toolUnavailable"
                          : "readOnly",
                  )}
        </span>
    );
    return (
        <PackageTools>
            {mainAction}
            <>
                {children}
                {secondary.map(actionButton)}
            </>
        </PackageTools>
    );
}
export function CachedVersions({
    item,
    lang,
    disabled,
    pinVersion,
}: Locale & { item: Entry; disabled: boolean; pinVersion: (id: string, version: string) => void }) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const selectedId = item?.id ?? "";
    const chooseCached = useCallback(
        (version: string) => pinVersion(selectedId, version === "auto" ? "" : version),
        [pinVersion, selectedId],
    );
    return (
        <>
            <div className="batch">
                <small>{t("cachedVersions")}</small>
                <Select
                    value={item.pinned ? item.current : "auto"}
                    onValueChange={chooseCached}
                    disabled={disabled}
                >
                    <SelectTrigger aria-label={t("cachedVersions")}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectGroup>
                            <SelectItem value="auto">{t("automatic")}</SelectItem>
                            {item.cached?.map((v) => (
                                <SelectItem value={v} key={v}>
                                    {v}
                                </SelectItem>
                            ))}
                        </SelectGroup>
                    </SelectContent>
                </Select>
            </div>
            <pre>
                uvx --isolated --from {item.name}
                {item.pinned ? "==" + item.current : ""} {item.detail.split(",")[0]}
            </pre>
        </>
    );
}
