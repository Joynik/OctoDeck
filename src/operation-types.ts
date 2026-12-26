export const tools = [
    "taps",
    "services",
    "adopt",
    "bundle",
    "clean",
    "diagnostics",
    "history",
] as const;
export type RecordEntry = {
    id: number;
    time: number;
    command: string;
    manager?: string;
    operation?: string;
    packageId?: string;
    duration_ms?: number | null;
    exit_code?: number | null;
    state: "done" | "failed" | "running" | "interrupted";
};
export type Activity = [RecordEntry[], string | null, string[], [number, number] | null];
export const hasConsole = (page: string) => ["bundle", "clean", "diagnostics"].includes(page);
