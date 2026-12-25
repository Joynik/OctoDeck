import { useEffect, useSyncExternalStore } from "react";

import { diagnostic } from "./diagnostics";

const listeners = new Set<() => void>();
const settingsIssues = new Set<string>();
let issues: Record<string, string> = {};
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
const snapshot = () => issues;
export function useIssues() {
    return useSyncExternalStore(subscribe, snapshot);
}
export function isSettingsIssue(source: string) {
    return settingsIssues.has(source);
}
export function publishIssue(source: string, text: string, settings = false) {
    if ((issues[source] ?? "") === text) {
        return;
    }
    issues = { ...issues };
    settingsIssues.delete(source);
    if (text) {
        diagnostic("issue", Number(settings));
        if (settings) {
            settingsIssues.add(source);
        }
        issues[source] = text;
    } else {
        delete issues[source];
    }
    for (const notify of listeners) {
        notify();
    }
}
export function useIssue(source: string, text: string) {
    useEffect(() => publishIssue(source, text), [source, text]);
}

export function useSettingsIssue(source: string, text: string) {
    useEffect(() => publishIssue(source, text, true), [source, text]);
}
