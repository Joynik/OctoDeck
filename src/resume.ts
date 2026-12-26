import type { Manager } from "./components/managers";
import { commands } from "./manual";
import type { Job } from "./queue";
export type Intent = {
    id: string;
    cask?: boolean;
    current?: string;
    latest?: string;
    python?: string;
    source?: string;
    location?: string[];
    op: "install" | "upgrade" | "remove" | "manual";
};
export type Checkpoint = Intent & {
    manager: Manager;
    state: "done" | "failed" | "queued" | "interrupted";
};
const storageKey = "octodeck.queue.v1";
function valid(v: Checkpoint) {
    return (
        v &&
        Object.hasOwn(commands, v.manager) &&
        typeof v.id === "string" &&
        !!v.id &&
        v.id.length <= 1024 &&
        !/\p{Cc}/u.test(v.id) &&
        ["install", "upgrade", "remove", "manual"].includes(v.op) &&
        ["done", "failed", "queued", "interrupted"].includes(v.state) &&
        (v.cask === undefined || typeof v.cask === "boolean") &&
        (v.location === undefined ||
            (Array.isArray(v.location) &&
                v.location.length === 3 &&
                v.location.every((value) => typeof value === "string" && value.length <= 4096))) &&
        [v.current, v.latest, v.python, v.source].every(
            (field) => field === undefined || (typeof field === "string" && field.length <= 2048),
        ) &&
        Object.keys(v).every((k) =>
            [
                "id",
                "manager",
                "state",
                "current",
                "latest",
                "python",
                "source",
                "location",
                "op",
                "cask",
            ].includes(k),
        )
    );
}
export function loadQueue(): Checkpoint[] {
    try {
        const data = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
        if (Array.isArray(data)) {
            return data.filter(valid);
        }
        if (!Array.isArray(data?.rows) || typeof data.id !== "string") {
            return [];
        }
        const rows: Checkpoint[] = data.rows;
        for (let i = 0; i < rows.length; i += chunkSize) {
            const value = localStorage.getItem(chunkKey(i));
            if (!value?.startsWith(data.id + "|")) {
                continue;
            }
            const states = value.slice(data.id.length + 1, data.id.length + 1 + chunkSize);
            for (let j = 0; j < states.length && i + j < rows.length; j++) {
                const state = stateCodes[states[j]];
                if (state && valid(rows[i + j])) {
                    rows[i + j].state = state;
                }
            }
        }
        return rows.filter(valid);
    } catch {
        return [];
    }
}
export function checkpoint(
    job: Job,
    state: Checkpoint["state"],
    outcomes?: import("./brew-batch").Outcome[],
): Checkpoint[] {
    const tasks = job.intents ?? [{ op: "manual" as const, id: job.manager }];
    const results = new Map(
        outcomes?.map(([id, cask, error]) => [
            String(cask) + ":" + id,
            error ? ("failed" as const) : ("done" as const),
        ]),
    );
    return tasks
        .map((intent) =>
            Object.assign({}, intent, {
                manager: job.manager,
                state: results.get(String(intent.cask) + ":" + intent.id) ?? state,
            }),
        )
        .filter(valid);
}
export function saveQueue(
    previous: Checkpoint[],
    jobs: Job[],
    running: Job | undefined,
    completed: Checkpoint[],
) {
    const rows = jobs.length
        ? [
              ...previous,
              ...completed,
              ...jobs.flatMap((j) => checkpoint(j, j === running ? "interrupted" : "queued")),
          ]
        : previous;
    if (rows.length) {
        localStorage.setItem(storageKey, JSON.stringify(rows));
    } else {
        localStorage.removeItem(storageKey);
    }
}

const chunkSize = 64;
const chunkKey = (offset: number) => storageKey + ".progress." + Math.floor(offset / chunkSize);
const stateCodes: Record<string, Checkpoint["state"]> = {
    i: "interrupted",
    d: "done",
    f: "failed",
    q: "queued",
};

// Replace the plan only when jobs are added, removed or reordered. Normal progress
// rewrites at most 64 state characters for a single package, before its command starts.
export class QueueJournal {
    private states: string[] = [];
    private id = "";
    private offset = 0;
    private previous?: Checkpoint[];
    private expected?: Job;
    private count = 0;
    private finished = 0;
    private initialized = false;
    sync(previous: Checkpoint[], jobs: Job[], completed: Checkpoint[], running?: Job) {
        if (
            this.initialized &&
            this.previous === previous &&
            this.count === jobs.length &&
            this.expected === jobs[0] &&
            this.finished === completed.length
        ) {
            return;
        }
        this.initialized = false;
        const oldLength = this.states.length;
        if (!jobs.length) {
            saveQueue(previous, [], undefined, []);
            this.states = [];
        } else {
            const rows = [
                ...previous,
                ...completed,
                ...jobs.flatMap((j) => checkpoint(j, j === running ? "interrupted" : "queued")),
            ];
            this.id = crypto.randomUUID();
            localStorage.setItem(storageKey, JSON.stringify({ id: this.id, rows }));
            this.states = rows.map((r) => r.state[0]);
        }
        for (let i = 0; i < oldLength; i += chunkSize) {
            localStorage.removeItem(chunkKey(i));
        }
        // Remove progress left by an interrupted session after recovery has been consolidated.
        if (!this.previous) {
            for (let i = 0; i < previous.length; i += chunkSize) {
                localStorage.removeItem(chunkKey(i));
            }
        }
        this.offset = previous.length + completed.length;
        this.previous = previous;
        this.expected = jobs[0];
        this.count = jobs.length;
        this.finished = completed.length;
        this.initialized = true;
    }
    private mark(rows: Checkpoint[]) {
        if (!this.initialized || !rows.length) {
            return;
        }
        for (const [i, row] of rows.entries()) {
            this.states[this.offset + i] = row.state[0];
        }
        const first = this.offset - (this.offset % chunkSize);
        for (let i = first; i < this.offset + rows.length; i += chunkSize) {
            localStorage.setItem(
                chunkKey(i),
                this.id + "|" + this.states.slice(i, i + chunkSize).join(""),
            );
        }
    }
    begin(job: Job) {
        this.mark(checkpoint(job, "interrupted"));
    }
    complete(rows: Checkpoint[], next: Job | undefined) {
        this.mark(rows);
        this.offset += rows.length;
        this.finished += rows.length;
        this.expected = next;
        this.count--;
    }
}
