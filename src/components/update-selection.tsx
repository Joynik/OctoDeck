import * as React from "react";
import { useCallback, useMemo } from "react";

import type { Outcome } from "@/brew-batch";
import { key, type Package } from "@/brew-package";
import { labels } from "@/i18n";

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
    lines,
    chosen,
    outcomes,
    lang,
}: {
    lines?: string[];
    chosen: Package[];
    outcomes: Outcome[];
    lang: number;
}) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const successes = useMemo(() => outcomes.filter((o) => o[2] === null), [outcomes]);
    const [expanded, set] = React.useState(false);
    const toggle = React.useCallback(
        (e: React.SyntheticEvent<HTMLDetailsElement>) => set(e.currentTarget.open),
        [],
    );
    return (
        <>
            {!!chosen.length && (
                <details onToggle={toggle}>
                    <summary>
                        {t("preview")} · {chosen.length}
                    </summary>
                    {expanded &&
                        chosen.map((p, i) => (
                            <div key={key(p)}>
                                {lines?.[i] && <code>{lines[i]}</code>}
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
