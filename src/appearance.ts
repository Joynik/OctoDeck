import type * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { type Group, sidebarKey, sources } from "./components/managers";
import { type OptionName, save, saved } from "./preferences";
export const colors = ["graphite", "yellow", "blue", "violet", "green", "rose"] as const;
function preference(name: OptionName, limit: number) {
    const n = saved(name);
    return Number.isInteger(n) && n >= 0 && n < limit ? n : 0;
}
export function usePreference(name: OptionName, limit: number) {
    const [value, setValue] = useState(() => preference(name, limit));
    const change = useCallback(
        (n: number) => {
            save(name, n);
            setValue(n);
        },
        [name],
    );
    return [value, change] as const;
}
export const optionalSections = [
    "news",
    "favorites",
    "categories",
    "charts",
    "recent",
    "changes",
    "bundle",
    "services",
    "macApps",
    "adopt",
    "taps",
    "clean",
    "diagnostics",
] as const;
const shared = ["news", "favorites"] as const;
export function sidebarItems(group: Group) {
    if (group === "brew") {
        return optionalSections;
    }
    return group === "mas" ? ([...shared, "macApps"] as const) : shared;
}

export const optionalFields = [
    "installCommand",
    "location",
    "packageIcons",
    "packageBadges",
    "packageVersions",
    "dependencyDetails",
] as const;
export function useAppearance() {
    const [hidden, setHidden] = useState(() => {
        const stored = saved("hiddenSections");
        const valid = new Set<string>(optionalFields);
        for (const group of sources) {
            for (const key of sidebarItems(group)) {
                valid.add(sidebarKey(group, key));
            }
        }
        const result = stored.filter((k) => valid.has(k));
        // Older settings used a single visibility switch across all managers.
        if (!stored.includes("scoped")) {
            for (const group of sources.filter((k) => k !== "brew")) {
                for (const key of sidebarItems(group)) {
                    if (stored.includes(key)) {
                        result.push(sidebarKey(group, key));
                    }
                }
            }
        }
        return result;
    });
    const toggleSection = useCallback(
        (key: string) => {
            const next = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
            save("hiddenSections", ["scoped", ...next]);
            setHidden(next);
        },
        [hidden],
    );
    useEffect(() => {
        document.documentElement.dataset.hidden = hidden.join(" ");
    }, [hidden]);
    const [lang, setLang] = usePreference("language", 3);
    const [mode, setMode] = usePreference("theme", 3);
    const [accent, setAccent] = usePreference("accent", 6);
    const [managerLabels, setManagerLabels] = usePreference("managerLabels", 2);
    const [managerIcons, setManagerIcons] = usePreference("managerIcons", 2);
    const [installMode, setInstallMode] = usePreference("installMode", 4);
    const [density, setDensity] = usePreference("density", 3);
    const [font, setFont] = usePreference("font", 3);
    const [fontSize, setSize] = usePreference("fontSize", 5);
    const [motion, setMotion] = usePreference("motion", 4);
    useEffect(() => {
        document.documentElement.style.fontSize = [13, 12, 14, 15, 16][fontSize] + "px";
        document.documentElement.style.fontFamily = [
            "-apple-system, BlinkMacSystemFont, sans-serif",
            "Helvetica Neue, sans-serif",
            "Menlo, monospace",
        ][font];
        document.documentElement.dataset.motion = String(motion);
        document.documentElement.style.setProperty("--row", [54, 45, 64][density] + "px");
    }, [fontSize, font, motion, density]);

    useEffect(() => {
        document.documentElement.lang = ["en", "ru", "uk"][lang];
        const media = matchMedia("(prefers-color-scheme: dark)");
        const update = () => {
            document.documentElement.classList.toggle(
                "dark",
                mode === 2 || (mode === 0 && media.matches),
            );
        };
        update();
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, [lang, mode]);
    useEffect(() => {
        document.documentElement.dataset.accent = colors[accent];
    }, [accent]);
    const chooseAccent = useCallback(
        function (e: React.MouseEvent<HTMLButtonElement>) {
            setAccent(Number(e.currentTarget.value));
        },
        [setAccent],
    );
    return {
        lang,
        hidden,
        toggleSection,
        setLang,
        mode,
        setMode,
        accent,
        managerLabels,
        setManagerLabels,
        managerIcons,
        setManagerIcons,
        installMode,
        setInstallMode,
        density,
        setDensity,
        font,
        setFont,
        fontSize,
        setSize,
        motion,
        setMotion,
        chooseAccent,
    };
}
