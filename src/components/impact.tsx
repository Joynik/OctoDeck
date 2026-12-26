import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { key, type Package } from "@/brew-package";
import { formatSize } from "@/format-size";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";
import { dependencyIndex } from "@/package-status";
import { releaseKind } from "@/update-policy";

import { Button } from "./ui/button";
export function Impact({
    item,
    lang,
    installed,
    expanded,
}: {
    expanded?: boolean;
    item: Package;
    lang: number;
    installed?: Package[];
}) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const [extra, set] = React.useState<{ status: string; versions: string[] }>();
    const [pending, wait] = React.useState(false);
    const [error, fail] = React.useState("");
    useIssue(t("impactReport") + " · " + item.id, error);
    const dependents = installed ? (dependencyIndex(installed).reverse.get(key(item)) ?? []) : [];
    const inspect = React.useCallback(async () => {
        wait(true);
        fail("");
        const errors: string[] = [];
        const capture = (e: unknown) => {
            errors.push(String(e));
            return undefined;
        };
        try {
            const raw = await invoke<string>("tool", {
                tool: "services",
                input: "",
                confirmed: null,
            }).catch(capture);
            const status = raw
                ? (JSON.parse(raw) as { name: string; status: string }[]).find(
                      (row) => row.name === item.id || row.name === item.id.split("/").at(-1),
                  )?.status
                : "";
            const versions = await invoke<{ version: string }[]>("version_history", {
                id: item.id,
                cask: item.cask,
            }).catch(capture);
            set({
                status: status || "",
                versions: [
                    ...new Set(
                        (versions ?? []).map((r) => r.version).filter((v) => v !== item.latest),
                    ),
                ].slice(0, 6),
            });
        } catch (e) {
            capture(e);
        } finally {
            fail(errors.join("\n"));
            wait(false);
        }
    }, [item.id, item.cask, item.latest]);
    return (
        <details open={expanded}>
            <summary>
                {labels.preview[lang]} · {labels.dependencies[lang]} {item.dependencies.length}
            </summary>
            {item.dependencies.length > 0 && (
                <p>{item.dependencies.map(([id]) => id).join(", ")}</p>
            )}
            <p>
                {labels.services[lang]} ·{" "}
                {
                    labels[
                        typeof item.service !== "boolean"
                            ? "unknown"
                            : item.service
                              ? "declared"
                              : "notDeclared"
                    ][lang]
                }
            </p>
            <p>
                {labels.sizeEstimate[lang]} · {formatSize(item.download_size, lang)} /{" "}
                {formatSize(item.installed_size, lang)}
            </p>
            {installed && (
                <p>
                    {t("dependents")} · {dependents.map((p) => p.name).join(", ") || "—"}
                </p>
            )}
            {releaseKind(item.current, item.latest) === "majorChange" && (
                <p>{t("migrationHint")}</p>
            )}
            {item.current && (
                <Button size="sm" variant="outline" disabled={pending} onClick={inspect}>
                    {t(pending ? "checking" : "impactReport")}
                </Button>
            )}
            {extra && (
                <>
                    <p>
                        {t("services")} · {extra.status || "—"}
                    </p>
                    <p>
                        {t("oldReleases")} · {extra.versions.join(", ") || "—"}
                    </p>
                    <small>{t("rollbackHint")}</small>
                </>
            )}
            <small>{labels.impactHint[lang]}</small>
        </details>
    );
}
