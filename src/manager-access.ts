import { invoke } from "@tauri-apps/api/core";
import * as React from "react";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
    enabledGroups,
    type Group,
    groupFor,
    type Manager,
    type ManagerStatus,
    membersFor,
    orderedGroups,
} from "@/components/managers";
import { useSettingsIssue } from "@/issues";
import { save, saved } from "@/preferences";

import { labels } from "./i18n";

export function useManagerAccess(initial: ManagerStatus | null, lang: number) {
    const [opened, showSettings] = useState(false);
    const toggleSettings = useCallback(() => showSettings((open) => !open), []);
    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape" && !e.defaultPrevented) {
                showSettings(false);
            }
            if (e.metaKey && e.key === ",") {
                e.preventDefault();
                showSettings(true);
            }
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);
    const [availability, setAvailability] = useState<ManagerStatus>(
        initial ?? { installed: [], running: false },
    );
    const [scanning, setScanning] = useState(false);
    const [failedScan, setFailedScan] = useState(!initial);
    const [chosenGroups, setEnabled] = useState(() => enabledGroups(saved("enabledManagers")));
    const [order, setOrder] = useState(() => saved("managerOrder"));
    const reorder = useCallback((next: Group[]) => {
        setOrder(next);
        save("managerOrder", next);
    }, []);
    const enabled = useMemo(
        () =>
            orderedGroups(
                chosenGroups.filter((g) => membersFor(g, availability).length),
                order,
            ),
        [chosenGroups, availability, order],
    );
    const awaitingScan =
        availability.partial &&
        !failedScan &&
        chosenGroups.some((g) => g === "pip" || g === "ollama");
    const settings = opened || (!enabled.length && !awaitingScan);
    const inFlight = React.useRef(false);
    const checkedAt = React.useRef(0);
    const scanGeneration = React.useRef(0);
    const scan = useCallback(async () => {
        const ticket = ++scanGeneration.current;
        inFlight.current = true;
        setScanning(true);
        try {
            const result = await invoke<ManagerStatus>("manager_status");
            if (ticket !== scanGeneration.current) {
                return null;
            }
            if (!result) {
                throw new Error("manager_status");
            }
            checkedAt.current = Date.now();
            setAvailability(result);
            setFailedScan(false);
            return result;
        } catch {
            if (ticket === scanGeneration.current) {
                setFailedScan(true);
            }
            return null;
        } finally {
            if (ticket === scanGeneration.current) {
                inFlight.current = false;
                setScanning(false);
            }
        }
    }, []);

    const scanned = React.useRef(false);
    useEffect(() => {
        if (
            (settings && Date.now() - checkedAt.current > 30000 && !inFlight.current) ||
            (awaitingScan && !scanned.current)
        ) {
            const timer = window.setTimeout(() => {
                scanned.current = true;
                void scan();
            }, 0);
            return () => window.clearTimeout(timer);
        }
        return undefined;
    }, [settings, scan, awaitingScan]);
    useSettingsIssue(
        "ToolAtlas · " + labels.managerSections[lang],
        failedScan ? labels.scanFailed[lang] : "",
    );
    const brewEnabled = enabled.includes("brew");
    const [requested, chooseManager] = useState<Manager>(chosenGroups[0]);
    const manager =
        enabled.includes(groupFor(requested)) && availability.installed.includes(requested)
            ? requested
            : enabled.length
              ? membersFor(enabled[0], availability)[0]
              : "brew";
    return {
        settings,
        showSettings,
        toggleSettings,
        availability,
        scanning,
        scan,
        enabled,
        chosenGroups,
        reorder,
        setEnabled,
        brewEnabled,
        manager,
        chooseManager,
    };
}
