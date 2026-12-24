import { Check, Copy } from "lucide-react";
import * as React from "react";

import { labels } from "@/i18n";
import { publishIssue } from "@/issues";

import { Button } from "./button";
export function CopyButton({ text, lang }: { text: string; lang: number }) {
    const [copied, set] = React.useState("");
    React.useEffect(() => {
        if (!copied) {
            return undefined;
        }
        const timer = setTimeout(() => set(""), 1800);
        return () => clearTimeout(timer);
    }, [copied]);
    const copy = React.useCallback(async () => {
        try {
            await navigator.clipboard.writeText(text);
            set(text);
        } catch (error) {
            publishIssue(labels.copy[lang], String(error));
        }
    }, [lang, text]);
    return (
        <Button variant="ghost" size="icon-sm" onClick={copy} title={labels.copy[lang]}>
            {copied === text ? <Check /> : <Copy />}
        </Button>
    );
}
