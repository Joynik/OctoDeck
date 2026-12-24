import { FileText, FolderOpen } from "lucide-react";
import * as React from "react";
import { useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { labels } from "@/i18n";

import { Action, type ToolControls } from "./tool-action";

export function Brewfile({
    lang,
    locked,
    perform,
    resetFile,
    setError,
}: ToolControls & { resetFile: () => void; setError: (value: string) => void }) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const [file, setFile] = useState("");
    const [fileName, setFileName] = useState("");
    const fileInput = React.useRef<HTMLInputElement>(null);
    const browseFile = useCallback(() => fileInput.current?.click(), []);
    const fileRead = React.useRef(0);
    const readFile = useCallback(
        async (e: React.ChangeEvent<HTMLInputElement>) => {
            const f = e.target.files?.[0];
            if (!f) {
                return;
            }
            e.target.value = "";
            const seq = ++fileRead.current;
            setFileName(f.name);
            setFile("");
            resetFile();
            if (f.size > 1048576) {
                setError("Brewfile > 1 MiB");
                return;
            }
            try {
                const contents = await f.text();
                if (seq === fileRead.current) {
                    setFile(contents);
                }
            } catch (err) {
                if (seq === fileRead.current) {
                    setError(String(err));
                }
            }
        },
        [resetFile, setError],
    );
    return (
        <>
            <div className="utility">
                <FileText />
                <span>
                    <b>{t("export")}</b>
                    <small>~/Downloads/Brewfile</small>
                </span>
                <Action command="export" label={t("export")} run={perform} disabled={locked} />
            </div>
            <div className="utility file-import">
                <FolderOpen />
                <span>
                    <b>{t("import")}</b>
                    <Button
                        className="file-picker"
                        variant="outline"
                        disabled={locked}
                        onClick={browseFile}
                        title={fileName || t("noFile")}
                    >
                        <span>{t("chooseFile")}</span>
                        <small>{fileName || t("noFile")}</small>
                    </Button>
                    <Input
                        ref={fileInput}
                        hidden
                        type="file"
                        aria-label={t("import")}
                        onChange={readFile}
                        disabled={locked}
                    />
                </span>
                <Action
                    command="import"
                    input={file}
                    label={t("import") + " · " + t("preview")}
                    run={perform}
                    disabled={!file || locked}
                />
            </div>
        </>
    );
}
