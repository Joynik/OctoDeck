import { useCallback, useSyncExternalStore } from "react";

import type { Manager } from "./components/managers";
type Stat = {
    attempt?: number;
    success?: number;
    duration?: number;
    error?: string;
    checking?: boolean;
};
const listeners = new Set<() => void>();
let stats: Record<string, Stat> = {};
const healthKey = (id: Manager, python?: string) =>
    JSON.stringify([id, id === "pip" ? python : undefined]);
const tickets = new Map<string, object>();
export function pruneHealth(missing: (key: string) => boolean) {
    const next = { ...stats };
    let changed = false;
    for (const key of Object.keys(next)) {
        if (missing(key)) {
            tickets.delete(key);
            delete next[key];
            changed = true;
        }
    }
    if (changed) {
        stats = next;
        for (const listener of listeners) {
            listener();
        }
    }
}
function record(key: string, patch: Stat) {
    const next = { ...stats };
    delete next[key];
    next[key] = { ...stats[key], ...patch };
    const keys = Object.keys(next);
    if (keys.length > 48) {
        const oldest = keys.find((k) => !tickets.has(k));
        if (oldest) {
            delete next[oldest];
        }
    }
    stats = next;
    for (const listener of listeners) {
        listener();
    }
}
export function monitor(manager: Manager, python?: string) {
    const key = healthKey(manager, python);
    const start = performance.now();
    const ticket = {};
    tickets.set(key, ticket);
    record(key, { checking: true });
    return (error = "") => {
        if (tickets.get(key) !== ticket) {
            return;
        }
        tickets.delete(key);
        const now = Date.now();
        record(key, {
            attempt: now,
            checking: false,
            error: error.slice(-2048),
            duration: Math.round(performance.now() - start),
            ...(!error && { success: now }),
        });
    };
}
function subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}
const snapshot = () => stats;
export function useHealth() {
    const data = useSyncExternalStore(subscribe, snapshot);
    return useCallback(
        (manager: Manager, python?: string): Stat => data[healthKey(manager, python)] ?? {},
        [data],
    );
}
