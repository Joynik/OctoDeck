import type { RecordEntry } from "./operation-types";
export const states = ["done", "failed", "running", "interrupted"] as const;
export const historyManager = (row: RecordEntry) => row.manager || row.command.split(" ")[0];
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
            (!source || historyManager(row) === source) &&
            terms.every((term) => row.command.toLowerCase().includes(term)),
    );
}

const number = (v: unknown) => (Number.isSafeInteger(v) ? String(v) : "—");
// Export only recognized verbs, never arguments, command output or paths.
export function diagnostic(rows: RecordEntry[]) {
    return rows
        .slice(0, 50)
        .map((row) => {
            const program = historyManager(row);
            const op = row.operation || row.command.split(/\s+/u)[1];
            const tool =
                /^(brew|mas|cargo|rustup|go|dart|pip|pipx|uv|uvx|npm|npx|pnpm|bun|bunx|mise|ollama|sdkmanager|skills)$/.test(
                    program,
                )
                    ? program
                    : "other";
            const action =
                /^(install|uninstall|add|update|upgrade|remove|doctor|cleanup|autoremove|services|outdated|reinstall|pull|pin|unpin|tool|cache|list|check)$/.test(
                    op,
                )
                    ? op
                    : "…";

            return [
                tool + " " + action,
                states.includes(row.state) ? row.state : "—",
                number(row.exit_code),
                number(row.duration_ms) + " ms",
            ].join(" | ");
        })
        .join("\n");
}
