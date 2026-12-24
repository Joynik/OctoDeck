import { invoke } from "@tauri-apps/api/core";
import { FolderOpen, Undo2 } from "lucide-react";
import * as React from "react";

import { labels } from "@/i18n";
import { useSettingsIssue } from "@/issues";

import { Button } from "./ui/button";

type Paths = { manual: Record<string, string>; detected: Record<string, string> };
const names = [
    "appdir",
    "brew",
    "mas",
    "cargo",
    "rustup",
    "go",
    "dart",
    "python3",
    "pipx",
    "uv",
    "uvx",
    "npm",
    "npx",
    "pnpm",
    "bun",
    "mise",
    "sdkmanager",
    "ollama",
];
export function LocalPaths({
    lang,
    refresh,
    python,
    busy,
}: {
    lang: number;
    python?: string;
    refresh: (key: string) => void;
    busy: boolean;
}) {
    const [paths, set] = React.useState<Paths>();
    const [pending, wait] = React.useState(false);
    const [error, fail] = React.useState("");
    useSettingsIssue(labels.localPaths[lang], error);
    React.useEffect(() => {
        let active = true;
        void invoke<Paths>("local_paths", { key: null, reset: false, python })
            .then((data) => active && set(data))
            .catch((e: unknown) => active && fail(String(e)));
        return () => {
            active = false;
        };
    }, [python]);
    const change = React.useCallback(
        async (e: React.MouseEvent<HTMLButtonElement>) => {
            const { value, dataset } = e.currentTarget;
            wait(true);
            try {
                const next = await invoke<Paths>("local_paths", {
                    key: value,
                    python,
                    reset: !!dataset.reset,
                });
                set(next);
                fail("");
                if (next.manual[value] !== paths?.manual[value]) {
                    refresh(value);
                }
            } catch {
                fail(labels.invalidLocation[lang] + " · " + value);
            } finally {
                wait(false);
            }
        },
        [refresh, lang, paths, python],
    );
    return (
        <>
            <h2>{labels.localPaths[lang]}</h2>
            <div className="settings-grid">
                {names.map((key) => {
                    const name = key === "appdir" ? labels.appFolder[lang] : key;
                    const manual = paths?.manual[key];
                    const path = manual ?? paths?.detected[key];
                    return (
                        <div className="setting gap-2" key={key}>
                            <span className="min-w-0 grow break-all">
                                {name}
                                <small className="select-text" title={path}>
                                    {path ?? (paths ? labels.notDetected[lang] : "…")}
                                </small>
                            </span>
                            {manual && (
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    title={labels.automatic[lang] + " · " + name}
                                    value={key}
                                    data-reset="true"
                                    disabled={busy || pending}
                                    onClick={change}
                                >
                                    <Undo2 />
                                </Button>
                            )}
                            <Button
                                variant="outline"
                                size="icon"
                                title={labels.localPaths[lang] + " · " + name}
                                value={key}
                                disabled={!paths || busy || pending}
                                onClick={change}
                            >
                                <FolderOpen />
                            </Button>
                        </div>
                    );
                })}
            </div>
        </>
    );
}
