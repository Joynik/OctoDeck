import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import { labels } from "@/i18n";
import { publishIssue } from "@/issues";

import type { Locale } from "./managers";
import { Button } from "./ui/button";
export function StartOllama({
    lang,
    ready,
    disabled,
}: Locale & { ready: () => void; disabled?: boolean }) {
    const [starting, setStarting] = React.useState(false);
    const launch = React.useCallback(async () => {
        setStarting(true);
        try {
            await invoke("start_ollama");
            publishIssue("Ollama.app", "");
            ready();
        } catch {
            publishIssue("Ollama.app", labels.ollamaOffline[lang]);
        } finally {
            setStarting(false);
        }
    }, [lang, ready]);
    return (
        <Button variant="outline" disabled={starting || disabled} onClick={launch}>
            {starting ? labels.checking[lang] : labels.start[lang] + " Ollama"}
        </Button>
    );
}
