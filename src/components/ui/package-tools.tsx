import { LockKeyhole, Pin, Star } from "lucide-react";
import * as React from "react";

import type { Entry } from "@/global-inventory";
import { labels } from "@/i18n";

import { type Manager, ManagerIcon, managers } from "../managers";
import { Button } from "./button";

type Locale = { lang: number };
export function FavoriteButton({
    lang,
    active,
    value,
    name,
    onClick,
}: Locale & {
    active: boolean;
    value: string;
    name?: string;
    onClick: React.MouseEventHandler<HTMLButtonElement>;
}) {
    const label = labels[active ? "unfavorite" : "addFavorite"][lang];
    return (
        <Button
            className="star"
            variant="ghost"
            size="icon"
            aria-pressed={active}
            title={name ? label + " · " + name : label}
            value={value}
            onClick={onClick}
        >
            <Star />
        </Button>
    );
}

export function PackageTools({ children }: { children: [React.ReactNode, React.ReactNode] }) {
    return (
        <div className="package-tools">
            <div className="primary-actions">{children[0]}</div>
            <div className="package-shortcuts">{children[1]}</div>
        </div>
    );
}

export function BrewKind({ lang, cask }: Locale & { cask: boolean }) {
    return (
        <span
            className={cask ? "tag cask" : "tag"}
            title={labels[cask ? "caskKind" : "formulaKind"][lang]}
        >
            {cask ? "Cask" : "Formula"}
        </span>
    );
}

export function PinBadge({
    manager,
    item,
    lang,
}: Locale & {
    manager: Manager;
    item: Partial<
        Pick<
            Entry,
            "protected" | "held" | "pinned" | "detail" | "origin" | "managed" | "mise_request"
        >
    >;
}) {
    const t = (key: keyof typeof labels) => labels[key][lang];
    const protectedTool = item.protected;
    const local = item.held || manager === "uvx";
    const external = manager !== "brew" && !local && !(manager === "npx" && item.managed);
    const source = local ? "OctoDeck" : managers[manager][0];
    const request = manager === "mise" ? item.mise_request : undefined;
    const hint = local
        ? t("heldHint")
        : request
          ? t("miseExactHint")
          : external
            ? t("nativePin")
            : t("canUnpin");
    const detail = request && !local ? request : item.origin;
    return (
        <>
            {protectedTool &&
                ["active", "default"].map(
                    (k) =>
                        item.detail?.includes(k) && (
                            <span
                                key={k}
                                className="tag pinned"
                                title={t(k === "active" ? "activeToolHint" : "defaultToolHint")}
                            >
                                <LockKeyhole />
                                {t(k === "active" ? "activeTool" : "defaultTool")}
                            </span>
                        ),
                )}
            {request && (!item.pinned || item.held) && (
                <span
                    className="tag"
                    title={t(request === "latest" ? "miseLatestHint" : "miseBranchHint")}
                >
                    {request === "latest" ? request : t("miseBranch") + " " + request + ".x"}
                </span>
            )}
            {item.pinned && (
                <span
                    className="tag pinned"
                    title={source + " · " + hint + (detail ? " · " + detail : "")}
                >
                    {external ? <LockKeyhole /> : <Pin />}
                    {t("pinned")}
                </span>
            )}
        </>
    );
}

export function InstalledShortcut({
    lang,
    manager,
    open,
}: Locale & { manager: Manager; open: () => void }) {
    return (
        <div className="installed-shortcut">
            <ManagerIcon manager={manager} original={false} />
            <h2>{managers[manager][0]}</h2>
            <p>{labels.installedHint[lang]}</p>
            <Button variant="outline" onClick={open}>
                {labels.showInstalled[lang]}
            </Button>
        </div>
    );
}
