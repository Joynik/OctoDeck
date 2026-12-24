import * as React from "react";
import { useCallback, useMemo } from "react";

import type { Outcome } from "@/brew-batch";
import { key, type Package } from "@/brew-package";
import { labels } from "@/i18n";
import { saved } from "@/preferences";

import { Impact } from "./impact";
import { Checkbox } from "./ui/checkbox";
export function UpdateCheck({
    item,
    checked,
    disabled,
    toggle,
}: {
    item: Package;
    checked: boolean;
    disabled: boolean;
    toggle: (id: string) => void;
}) {
    const id = key(item);
    const onChange = useCallback(() => toggle(id), [id, toggle]);
    return (
        <Checkbox
            aria-label={item.id}
            checked={checked}
            disabled={disabled || item.pinned}
            onCheckedChange={onChange}
        />
    );
}
export function BatchSummary({
    chosen,
    filtered,
    outcomes,
    lang,
}: {
    chosen: Package[];
    filtered: Package[];
    outcomes: Outcome[];
    lang: number;
}) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const successes = useMemo(() => outcomes.filter((o) => o[2] === null), [outcomes]);
    const hiddenCount = useMemo(() => {
        if (!chosen.length) {
            return 0;
        }
        const visible = new Set(filtered);
        return chosen.filter((p) => !visible.has(p)).length;
    }, [chosen, filtered]);
    return (
        <>
            {!!chosen.length && (
                <details>
                    <summary>
                        {t("selected")} · {chosen.length} · {t("hiddenCount")} · {hiddenCount}
                    </summary>
                    {chosen.map((p) => (
                        <div key={key(p)}>
                            <code>
                                brew{" "}
                                {p.cask && saved("caskReinstall") === 1 ? "reinstall" : "upgrade"}{" "}
                                --
                                {p.cask ? "cask" : "formula"} {p.id}
                            </code>
                            {p.id} · {p.tap} · {p.current} → {p.latest}
                            <Impact item={p} lang={lang} />
                        </div>
                    ))}
                </details>
            )}
            {successes.length > 0 && (
                <details>
                    <summary>
                        {t("success")} · {successes.length}
                    </summary>
                    {successes.map(([id, cask]) => (
                        <div key={String(cask) + id}>
                            {id} · {t(cask ? "cask" : "formula")} · {t("success")}
                        </div>
                    ))}
                </details>
            )}
        </>
    );
}
