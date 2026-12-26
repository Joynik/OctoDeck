import type { Manager } from "./components/managers";
export type Guard = "globalBatch" | "removal" | "batch" | "cleanup" | "restore" | "quarantine";
export type Job = {
    intents?: import("./resume").Intent[];
    group?: object;
    guard?: Guard;
    snapshotPython?: string;
    manager: Manager;
    keys: string[];
    title: string;
    run: (report?: (outcomes: import("./brew-batch").Outcome[]) => void) => Promise<void>;
    attempts?: number;
    afterGroup?: () => void;
};
export function schedule(current: Job[], batch: Job[]) {
    const keys = new Set(current.flatMap((j) => j.keys));
    const next = [];
    for (const job of batch) {
        if (job.keys.length && !job.keys.some((k) => keys.has(k))) {
            next.push(job);
            for (const k of job.keys) {
                keys.add(k);
            }
        }
    }
    return next;
}
export function shouldRetry(first: Job | undefined, message: string) {
    return !!(
        first?.attempts &&
        first.attempts < 3 &&
        /\b(?:offline|network|timeout|timed out|connection reset|temporarily unavailable|could not resolve host|HTTP 50[234])\b/iu.test(
            message,
        )
    );
}
export function finish(rows: Job[], message: string) {
    const [first, ...rest] = rows;
    if (first.attempts && shouldRetry(first, message)) {
        rest.push({ ...first, attempts: first.attempts + 1 });
    }
    return rest;
}
