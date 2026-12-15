import { invoke } from "@tauri-apps/api/core";
import { CircleCheck, CircleHelp, CircleX, ShieldAlert } from "lucide-react";
import * as React from "react";

import { labels } from "@/i18n";
type Result = Partial<Record<"signature" | "gatekeeper" | "quarantine", boolean | null>>;
export function Protection({ id, lang }: { id: string; lang: number }) {
    const [data, set] = React.useState<Result>();
    React.useEffect(() => {
        let active = true;
        void invoke<Result>("protection", { id })
            .then((v) => active && set(v ?? {}))
            .catch(() => active && set({}));
        return () => {
            active = false;
        };
    }, [id]);
    if (!data) {
        return <p className="pending">{labels.loading[lang]}</p>;
    }
    return (
        <dl>
            {(["signature", "gatekeeper", "quarantine"] as const).map((k) => {
                const v = data[k],
                    q = k === "quarantine";
                const label =
                    labels[
                        typeof v !== "boolean"
                            ? "unknown"
                            : q
                              ? v
                                  ? "present"
                                  : "absent"
                              : v
                                ? "passed"
                                : "rejected"
                    ][lang];
                const Icon =
                    typeof v !== "boolean"
                        ? CircleHelp
                        : q && v
                          ? ShieldAlert
                          : q || v
                            ? CircleCheck
                            : CircleX;
                return (
                    <React.Fragment key={k}>
                        <dt>{k === "gatekeeper" ? "Gatekeeper" : labels[k][lang]}</dt>
                        <dd title={label}>
                            <Icon
                                aria-label={label}
                                className={
                                    typeof v !== "boolean"
                                        ? ""
                                        : q && v
                                          ? "caution"
                                          : q || v
                                            ? "good"
                                            : "danger"
                                }
                            />
                        </dd>
                    </React.Fragment>
                );
            })}
        </dl>
    );
}
