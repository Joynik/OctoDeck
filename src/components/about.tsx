import { invoke } from "@tauri-apps/api/core";
import { ExternalLink, MessageSquareWarning } from "lucide-react";
import * as React from "react";
import { useCallback, useState } from "react";

import { labels } from "@/i18n";
import { useIssue } from "@/issues";

import mark from "../../src-tauri/mark.svg";
import { version } from "../../src-tauri/tauri.conf.json";
import { Button } from "./ui/button";

const repo = "https://github.com/Joynik/ToolAtlas";
export function About({ lang }: { lang: number }) {
    const [error, setError] = useState("");
    useIssue("ToolAtlas · GitHub", error);
    const open = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
        void invoke("open_website", { address: e.currentTarget.value }).catch((err: unknown) =>
            setError(String(err)),
        );
    }, []);
    return (
        <>
            <h2>{labels.aboutApp[lang]}</h2>
            <div className="setting flex-wrap gap-2">
                <img width="52" src={mark} alt="" />
                <span className="grow text-lg">
                    ToolAtlas{" "}
                    <small>
                        {labels.version[lang]} {version} · Apple Silicon
                    </small>
                </span>
                <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="ghost" value={repo} onClick={open}>
                        <ExternalLink />
                        GitHub
                    </Button>
                    <Button size="sm" variant="ghost" value={repo + "/releases"} onClick={open}>
                        <ExternalLink />
                        {labels.release[lang]}
                    </Button>
                    <Button size="sm" variant="outline" value={repo + "/issues/new"} onClick={open}>
                        <MessageSquareWarning />
                        {labels.feedback[lang]}
                    </Button>
                </div>
            </div>
        </>
    );
}
