import { FolderOpen, Server } from "lucide-react";
import * as React from "react";

import { type Package } from "@/brew-package";
import { Button } from "@/components/ui/button";
import { labels } from "@/i18n";

import { Action, type ToolControls } from "./tool-action";
import type { Service } from "./use-tool-rows";
const statuses: Record<string, keyof typeof labels> = {
    started: "started",
    stopped: "stopped",
    none: "inactive",
    error: "failed",
    unknown: "unknown",
};

export function ServiceList({
    lang,
    locked,
    perform,
    services,
    service,
    loading,
    pick,
}: ToolControls & {
    services: Service[];
    service?: Service;
    loading: boolean;
    pick: React.MouseEventHandler<HTMLButtonElement>;
}) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    return (
        <>
            {services.map((s) => (
                <div key={s.name} className="service-row">
                    <Button
                        variant="ghost"
                        className="data-row"
                        value={s.name}
                        onClick={pick}
                        aria-pressed={s === service}
                    >
                        <Server />
                        <span className="row-copy">
                            <b>{s.name}</b>
                            <small>{s.user}</small>
                        </span>
                        <span
                            className={
                                s.status === "started"
                                    ? "good"
                                    : s.status === "error"
                                      ? "danger"
                                      : "muted"
                            }
                        >
                            ● {t(statuses[s.status] ?? "unknown")}
                        </span>
                    </Button>
                    <div className="service-actions">
                        {(s.status === "started"
                            ? (["stop", "restart"] as const)
                            : (["start", "run", "stop"] as const)
                        ).map((cmd) => (
                            <Action
                                key={cmd}
                                command={cmd}
                                label={t(cmd)}
                                input={s.name}
                                run={perform}
                                disabled={locked}
                            />
                        ))}
                    </div>
                </div>
            ))}
            {!loading && !services.length && <p>{t("empty")}</p>}
        </>
    );
}
export function ServiceInfo({
    lang,
    service,
    packages,
}: {
    lang: number;
    service: Service;
    packages: Package[];
}) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const formula = packages.find(
        (p) => !p.cask && p.current && p.id.split("/").at(-1) === service?.name,
    );
    return (
        <>
            <h2>
                <Server />
                {service.name}
            </h2>
            <p>{formula?.description}</p>
            <dl>
                <dt>{t("stateLabel")}</dt>
                <dd>{t(statuses[service.status] ?? "unknown")}</dd>
                {service.user && (
                    <>
                        <dt>{t("serviceUser")}</dt>
                        <dd>{service.user}</dd>
                    </>
                )}
                {formula && (
                    <>
                        <dt>{t("version")}</dt>
                        <dd>{formula.current}</dd>
                        <dt>{t("taps")}</dt>
                        <dd>{formula.tap}</dd>
                    </>
                )}
                {service.exit_code !== undefined && service.exit_code !== null && (
                    <>
                        <dt>{t("exitCode")}</dt>
                        <dd>{service.exit_code}</dd>
                    </>
                )}
            </dl>
            {service.file && (
                <div className="location">
                    <h3>
                        <FolderOpen />
                        {t("location")}
                    </h3>
                    <code>{service.file}</code>
                </div>
            )}
        </>
    );
}
