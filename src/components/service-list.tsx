import { invoke } from "@tauri-apps/api/core";
import { FileText, FolderOpen, Server } from "lucide-react";
import * as React from "react";

import { type Package } from "@/brew-package";
import { Button } from "@/components/ui/button";
import { labels } from "@/i18n";
import { publishIssue } from "@/issues";

import { Action, type ToolControls } from "./tool-action";
import { CopyButton } from "./ui/copy-button";
import { EmptyState } from "./ui/selection";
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
            {!loading && !services.length && <EmptyState>{t("empty")}</EmptyState>}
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
                        <dd>
                            {service.user} · {t(service.user === "root" ? "system" : "userService")}
                        </dd>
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
            {(["file", "log_path", "error_log_path"] as const).map((field) => (
                <ServiceFile
                    key={service.name + field + service[field]}
                    field={field}
                    service={service}
                    lang={lang}
                />
            ))}
        </>
    );
}

function ServiceFile({
    service,
    field,
    lang,
}: {
    service: Service;
    field: "file" | "log_path" | "error_log_path";
    lang: number;
}) {
    const [log, show] = React.useState<string>();
    const [loading, wait] = React.useState(false);
    const path = service[field];
    const load = React.useCallback(
        async (e: React.MouseEvent<HTMLButtonElement>) => {
            const reveal = e.currentTarget.value === "reveal";
            wait(true);
            try {
                const data = await invoke<string>("service_file", {
                    name: service.name,
                    field,
                    reveal,
                });
                if (!reveal) {
                    show(data);
                }
            } catch (error) {
                publishIssue(service.name, String(error));
            } finally {
                wait(false);
            }
        },
        [service.name, field],
    );
    if (!path) {
        return null;
    }
    return (
        <div className="location">
            <h3>
                {labels[field][lang]}
                <CopyButton text={path} lang={lang} />
                <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={load}
                    disabled={loading}
                    value="reveal"
                    title={labels.finder[lang]}
                >
                    <FolderOpen />
                </Button>
                {field !== "file" && (
                    <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={load}
                        disabled={loading}
                        title={log === undefined ? labels.preview[lang] : labels.refresh[lang]}
                    >
                        <FileText />
                    </Button>
                )}
            </h3>
            <code>{path}</code>
            {log !== undefined && <pre className="tool-console">{log || labels.empty[lang]}</pre>}
        </div>
    );
}
