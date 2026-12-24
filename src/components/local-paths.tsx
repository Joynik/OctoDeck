import { invoke } from "@tauri-apps/api/core";
import { Check, FolderOpen, Undo2 } from "lucide-react";
import * as React from "react";

import { labels } from "@/i18n";
import { useSettingsIssue } from "@/issues";

import { Button } from "./ui/button";

type Paths = {
    interpreters: string[];
    manual: Record<string, string>;
    detected: Record<string, string>;
};
const names = [
    "python3",
    "appdir",
    "brew",
    "mas",
    "cargo",
    "rustup",
    "go",
    "dart",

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
    refresh: (key: string, interpreter?: string) => void;
    busy: boolean;
}) {
    const [paths, set] = React.useState<Paths>();
    const [pending, wait] = React.useState(false);
    const [error, fail] = React.useState("");
    useSettingsIssue(labels.localPaths[lang], error);
    React.useEffect(() => {
        let active = true;
        void invoke<Paths>("local_paths", { key: null, reset: false })
            .then((data) => active && set(data))
            .catch((e: unknown) => active && fail(String(e)));
        return () => {
            active = false;
        };
    }, []);
    const change = React.useCallback(
        async (e: React.MouseEvent<HTMLButtonElement>) => {
            const { value, dataset } = e.currentTarget;
            wait(true);
            try {
                const next = await invoke<Paths>("local_paths", {
                    key: value,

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
        [refresh, lang, paths],
    );
    const choosePython = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => refresh("python3", e.currentTarget.value),
        [refresh],
    );
    const interpreters = paths?.interpreters ?? [];
    const active = python ?? interpreters[0];
    return (
        <>
            <h2>{labels.localPaths[lang]}</h2>
            <div className="settings-grid">
                {names.map((key) => {
                    const isPython = key === "python3";
                    const name = isPython
                        ? labels.pythonInterpreter[lang]
                        : key === "appdir"
                          ? labels.appFolder[lang]
                          : key;
                    const manual = paths?.manual[key];
                    const location = manual ?? paths?.detected[key];
                    return (
                        <div className="setting gap-2" key={key} data-python={isPython}>
                            <span className="min-w-0 grow break-all">
                                {name}
                                {isPython && interpreters.length > 0 && !manual ? null : (
                                    <small className="select-text" title={location}>
                                        {location ?? (paths ? labels.notDetected[lang] : "…")}
                                    </small>
                                )}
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
                            {isPython && interpreters.length > 0 && (
                                <div className="python-paths">
                                    {interpreters.map((path) => (
                                        <Button
                                            variant="outline"
                                            key={path}
                                            value={path}
                                            title={path}
                                            disabled={busy || pending}
                                            aria-pressed={active === path}
                                            onClick={choosePython}
                                        >
                                            <Check
                                                className={
                                                    active === path ? undefined : "invisible"
                                                }
                                            />
                                            <span>
                                                {path
                                                    .split("/")
                                                    .pop()
                                                    ?.replace(/^python3\./, "Python 3.")}
                                            </span>
                                            <small>{path}</small>
                                        </Button>
                                    ))}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </>
    );
}
