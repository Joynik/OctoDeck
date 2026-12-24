import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { labels, message } from "@/i18n";
import { useSettingsIssue } from "@/issues";
import type { Guard } from "@/queue";

import { settingHints } from "./setting-hints";
import { SettingToggle } from "./setting-toggle";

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
            <h2>{labels.security[lang]}</h2>
            <p className="muted">{labels.authHint[lang]}</p>
            <div className="settings-grid">
                {rules.map((k) => (
                    <SettingToggle
                        key={k}
                        label={labels[k][lang]}
                        hint={settingHints[k][lang]}
                        disabled={!data || busy}
                        checked={!!data?.[k]}
                        value={k}
                        onClick={toggle}
                    />
                ))}
            </div>
        </>
    );
}
