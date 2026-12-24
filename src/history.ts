import type { RecordEntry } from "./operation-types";
export const states = ["done", "failed", "running", "interrupted"] as const;
export function matchHistory(
    rows: RecordEntry[],
    query: string,
    state: number,
    day: string,
    source: string,
) {
    const terms = query.trim().toLowerCase().split(/\s+/u);
    const start = new Date(day + "T00:00:00");
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return rows.filter(
        (row) =>
            (!state || row.state === states[state - 1]) &&
            (!day || (row.time >= start.getTime() && row.time < end.getTime())) &&
            (!source || row.command.split(" ")[0] === source) &&
            terms.every((term) => row.command.toLowerCase().includes(term)),
    );
}
