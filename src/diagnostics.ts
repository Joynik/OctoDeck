import { invoke } from "@tauri-apps/api/core";
type EventName = "page" | "inventory" | "loadError" | "renderError" | "promiseError" | "issue";
export function diagnostic(event: EventName, a = 0, b = 0, c = 0) {
    void invoke("diagnostic", { event, values: [a, b, c] }).catch(() => undefined);
}
