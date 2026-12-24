import { useCallback, useMemo, useState } from "react";

import { type Selection } from "@/components/versions";
import { save, saved } from "@/preferences";

import { key, type Package } from "./brew-package";

export function useBrewSources() {
    const [selection, setSelection] = useState<Selection>();
    const chooseVersion = useCallback(
        (target: Package, fromTap: boolean) => setSelection({ item: target, source: fromTap }),
        [],
    );
    const closeVersion = useCallback(() => setSelection(undefined), []);
    const [preferred, setPreferred] = useState(() => saved("preferredSources"));
    const sources = useMemo(() => {
        const byId = new Map<string, string>();
        for (const pair of preferred) {
            const [id, target] = pair.split("=");
            if (!byId.has(id)) {
                byId.set(id, target ?? "");
            }
        }
        return byId;
    }, [preferred]);
    const preferenceFor = useCallback(
        (p: Package) => (p.current ? (sources.get(key(p)) ?? "") : ""),
        [sources],
    );
    const rememberSource = useCallback(
        (p: Package, target: string, activated = false) => {
            const origin = p.tap + "/" + p.id.split("/").at(-1);
            const reverse = target.startsWith("homebrew/core/")
                ? target.slice("homebrew/core/".length)
                : target;
            const next = preferred.filter(
                (s) =>
                    !s.startsWith(key(p) + "=") &&
                    !(activated && s === "false:" + reverse + "=" + origin),
            );
            if (target) {
                next.push(key(p) + "=" + target);
            }
            save("preferredSources", next);
            setPreferred(next);
        },
        [preferred],
    );
    return { selection, chooseVersion, closeVersion, preferenceFor, rememberSource };
}
