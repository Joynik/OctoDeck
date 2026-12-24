import { invoke } from "@tauri-apps/api/core";
import { Folder, Terminal } from "lucide-react";
import * as React from "react";

import { labels } from "@/i18n";
import { publishIssue } from "@/issues";
import { manualCommand } from "@/manual";

import type { Manager } from "./managers";
import { Button } from "./ui/button";
import { CopyButton } from "./ui/copy-button";

export function Reference({
    lang,
    text,
    title,
    configId,
    command = false,
}: {
    lang: number;
    text: string;
    title: string;
    configId?: string;
    command?: boolean;
}) {
    const show = React.useCallback(() => {
        void invoke("package_location", {
            configId: configId ?? null,
            path: configId ? null : text,
            reveal: true,
        }).catch((e: unknown) => publishIssue(labels.finder[lang], String(e)));
    }, [lang, configId, text]);
    return (
        <div className="location" data-reference={command ? "command" : "path"}>
            <h3>
                {command ? <Terminal /> : <Folder />}
                {title}
                <span className="ml-auto" />
                {!command && (
                    <Button
                        size="icon-sm"
                        variant="ghost"
                        title={labels.finder[lang]}
                        onClick={show}
                    >
                        <Folder />
                    </Button>
                )}
                <CopyButton lang={lang} text={text} />
            </h3>
            <code>{text}</code>
        </div>
    );
}
type Props = {
    manager: Manager;
    id: string;
    lang: number;
    cask?: boolean;
    showCommand?: boolean;
    path?: string | null;
};
export function PackageReference({ manager, id, lang, cask, path, showCommand = true }: Props) {
    const command = showCommand && manualCommand(manager, id, cask);
    const [config, set] = React.useState<{ id: string; file: string }>();
    React.useEffect(() => {
        if (manager !== "brew" || !path) {
            return undefined;
        }
        let active = true;
        const timer = setTimeout(() => {
            void invoke<string | null>("package_location", {
                configId: id,
                path: null,
                reveal: false,
            })
                .then((file) => {
                    if (active && file) {
                        return set({ id, file });
                    }
                    return undefined;
                })
                .catch((e: unknown) => {
                    if (active) {
                        publishIssue(labels.configFile[lang], String(e));
                    }
                });
        }, 150);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [manager, id, path, lang]);
    return (
        <>
            {command && (
                <Reference command lang={lang} text={command} title={labels.installCommand[lang]} />
            )}
            {path &&
                [...new Set(manager === "skills" ? path.split("\n").filter(Boolean) : [path])].map(
                    (location) => (
                        <Reference
                            key={location}
                            lang={lang}
                            text={location}
                            title={labels.location[lang]}
                        />
                    ),
                )}
            {path && config?.id === id && (
                <Reference
                    configId={id}
                    lang={lang}
                    text={config.file}
                    title={labels.configFile[lang]}
                />
            )}
        </>
    );
}
