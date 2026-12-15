import { useEffect, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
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
export function publishIssue(source: string, text: string) {
    if ((issues[source] ?? "") === text) {
        return;
    }
    issues = { ...issues };
    if (text) {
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
