import { Eye } from "lucide-react";
import * as React from "react";

import { labels } from "@/i18n";
export function UpdateEye({ excluded, lang }: { excluded: boolean; lang?: number }) {
    const icon = <Eye className={excluded ? "danger" : "good"} aria-hidden="true" />;
    if (lang === undefined) {
        return icon;
    }
    const label = labels[excluded ? "updatesExcluded" : "updatesIncluded"][lang];
    return (
        <span className="update-eye" title={label}>
            {icon}
            <span className="sr-only">{label}</span>
        </span>
    );
}
