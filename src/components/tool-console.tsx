import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

// Completed diagnostics and previews retain their full transcript in the inspector.
export function ToolConsole({ trace, label }: { trace: string; label: string }) {
    const [output, show] = React.useState("");
    const view = React.useRef<HTMLPreElement>(null);
    React.useEffect(() => {
        let active = true;
        void invoke<string[]>("tool_output", { id: trace, offset: 0 })
            .then((lines) => active && show(lines.join("\n")))
            .catch(() => false);
        return () => {
            active = false;
        };
    }, [trace]);
    React.useEffect(() => {
        const el = view.current;
        if (el && output) {
            el.scrollTop = el.scrollHeight;
        }
    }, [output]);
    return output ? (
        <pre ref={view} className="tool-console" aria-label={label}>
            {output}
        </pre>
    ) : null;
}
