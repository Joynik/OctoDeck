import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { labels, message } from "@/i18n";
import { useSettingsIssue } from "@/issues";
import type { Guard } from "@/queue";

import { settingHints } from "./setting-hints";
import { Checkbox } from "./ui/checkbox";

const rules = ["launch", "removal", "batch", "cleanup", "restore", "quarantine"] as const;
type Rules = Record<Guard | "launch", boolean>;
export function SecuritySettings({ lang }: { lang: number }) {
    const [data, set] = React.useState<Rules>();
    const [error, fail] = React.useState("");
    const [busy, wait] = React.useState(false);
    useSettingsIssue(labels.security[lang], message(error, lang));
    React.useEffect(() => {
        let active = true;
        void invoke<Rules>("security_rules", { next: null, unlock: false })
            .then((value) => active && set(value))
            .catch((e: unknown) => active && fail(String(e)));
        return () => {
            active = false;
        };
    }, []);
    const toggle = React.useCallback(
        async (e: React.MouseEvent<HTMLButtonElement>) => {
            if (!data || busy) {
                return;
            }
            const key = e.currentTarget.value as keyof Rules;
            wait(true);
            fail("");
            try {
                set(
                    await invoke<Rules>("security_rules", {
                        next: { ...data, [key]: !data[key] },
                        unlock: false,
                    }),
                );
            } catch (err) {
                fail(String(err));
            } finally {
                wait(false);
            }
        },
        [data, busy],
    );
    return (
        <>
            <h2>Touch ID</h2>
            <p className="muted">{labels.authHint[lang]}</p>
            <div className="settings-grid">
                {rules.map((k) => (
                    <label className="setting" key={k}>
                        <span>
                            {labels[k][lang]}
                            <small>{settingHints[k][lang]}</small>
                        </span>
                        <Checkbox
                            aria-label={labels[k][lang]}
                            disabled={!data || busy}
                            checked={!!data?.[k]}
                            value={k}
                            onClick={toggle}
                        />
                    </label>
                ))}
            </div>
        </>
    );
}
