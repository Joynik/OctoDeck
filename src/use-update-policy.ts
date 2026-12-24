import { useCallback, useEffect, useMemo, useState } from "react";

import { key, type Package } from "./brew-package";
import { saved, saveSettings } from "./preferences";
import { canUpgrade, parseRule, updateExclusions } from "./update-policy";
export function useUpdatePolicy(installed: Package[]) {
    const [rules, change] = useState(() => saved("deferredUpdates"));
    const [always, setAlways] = useState(() => saved("excluded"));
    const [clock, tick] = useState(Date.now);
    useEffect(() => {
        const next = rules
            .map((value) => parseRule(value)?.[2] ?? 0)
            .filter((time) => time > clock)
            .toSorted((a, b) => a - b)[0];
        if (!next) {
            return undefined;
        }
        const timer = window.setTimeout(
            () => tick(Date.now()),
            Math.min(2147483647, Math.max(0, next - Date.now())),
        );
        return () => window.clearTimeout(timer);
    }, [rules, clock]);
    const exclusions = useMemo(
        () => updateExclusions(installed, always, rules, clock),
        [installed, always, rules, clock],
    );
    const updates = useMemo(
        () =>
            installed.filter(
                (p) =>
                    canUpgrade(p, exclusions) ||
                    (p.possible_update && !p.pinned && !exclusions.has(key(p))),
            ),
        [installed, exclusions],
    );
    const toggleExclude = useCallback(
        (p: Package, mode?: "version" | "week") => {
            const id = key(p);
            const permanent = always.filter((k) => k !== id);
            const pending = rules.filter((value) => parseRule(value)?.[0] !== id);
            if (mode) {
                pending.push(
                    JSON.stringify([
                        id,
                        mode === "version" ? p.latest : "",
                        mode === "week" ? Date.now() + 7 * 86400000 : 0,
                    ]),
                );
            } else if (!exclusions.has(id)) {
                permanent.push(id);
            }
            setAlways(permanent);
            change(pending);
            saveSettings({ excluded: permanent, deferredUpdates: pending });
        },
        [always, rules, exclusions],
    );
    return { updates, exclusions, toggleExclude };
}
