import { invoke } from "@tauri-apps/api/core";
import { Check, FolderOpen, Undo2 } from "lucide-react";
import * as React from "react";

import { labels } from "@/i18n";
import { useSettingsIssue } from "@/issues";

import { settingHints } from "./setting-hints";
import { Button } from "./ui/button";

type Paths = {
    home?: string;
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
    busy,
}: {
    lang: number;
    refresh: (key: string) => void;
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
            const key = dataset.interpreter ? "python3" : value;
            wait(true);
            try {
                const next = await invoke<Paths>("local_paths", {
                    key,
                    interpreter: dataset.interpreter,
                    reset: !!dataset.reset,
                });
                set(next);
                fail("");
                if (dataset.interpreter || next.manual[key] !== paths?.manual[key]) {
                    refresh(key);
                }
            } catch {
                fail(labels.invalidLocation[lang] + " · " + key);
            } finally {
                wait(false);
            }
        },
        [refresh, lang, paths],
    );
    const interpreters = paths?.interpreters ?? [];
    const active = interpreters[0];
    const home = paths?.home;
    const display = (path?: string) =>
        home && path?.startsWith(home + "/")
            ? "~" + path.slice(home.length)
            : path === home && home
              ? "~"
              : path;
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
                    const location = display(manual ?? paths?.detected[key]);
                    return (
                        <div className="setting gap-2" key={key} data-python={isPython}>
                            <span className="min-w-0 grow break-all">
                                {name}
                                {isPython && interpreters.length > 0 ? (
                                    <small>{settingHints.pythonDefault[lang]}</small>
                                ) : (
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
                                            title={display(path)}
                                            data-interpreter={path}
                                            disabled={busy || pending}
                                            aria-pressed={active === path}
                                            onClick={change}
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
                                            <small>{display(path)}</small>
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
