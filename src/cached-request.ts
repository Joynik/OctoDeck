import { invoke } from "@tauri-apps/api/core";

import { saved } from "./preferences";
export function cached<T>() {
    const entries = new Map<string, { until: number; task: Promise<T> }>();
    return (command: string, args: Record<string, string>) => {
        const key = JSON.stringify([command, args, saved("githubCli")]);
        const now = Date.now();
        const existing = entries.get(key);
        if (existing && existing.until > now) {
            return existing.task;
        }
        if (entries.size >= 100) {
            entries.delete(entries.keys().next().value ?? "");
        }
        const task = invoke<T>(command, args).catch((err: unknown) => {
            entries.delete(key);
            throw err;
        });
        entries.set(key, { task, until: now + 900000 });
        return task;
    };
}
