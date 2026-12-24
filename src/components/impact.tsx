import * as React from "react";

import type { Package } from "@/brew-package";
import { labels } from "@/i18n";
function size(n?: number | null) {
    return typeof n !== "number"
        ? "—"
        : (n / 1048576).toLocaleString(undefined, { maximumFractionDigits: 2 }) + " MiB";
}
export function Impact({ item, lang }: { item: Package; lang: number }) {
    return (
        <details>
            <summary>
                {labels.preview[lang]} · {labels.dependencies[lang]} {item.dependencies.length}
            </summary>
            {item.dependencies.length > 0 && (
                <p>{item.dependencies.map(([id]) => id).join(", ")}</p>
            )}
            <p>
                {labels.services[lang]} ·{" "}
                {
                    labels[
                        typeof item.service !== "boolean"
                            ? "unknown"
                            : item.service
                              ? "declared"
                              : "notDeclared"
                    ][lang]
                }
            </p>
            <p>
                {labels.sizeEstimate[lang]} · {size(item.download_size)} /{" "}
                {size(item.installed_size)}
            </p>
            <small>{labels.impactHint[lang]}</small>
        </details>
    );
}
