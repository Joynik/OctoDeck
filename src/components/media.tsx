import { invoke } from "@tauri-apps/api/core";
import { AppWindow, Box, GitBranch, Globe } from "lucide-react";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import type { Package } from "@/brew-package";
import { CatalogContext, metadataFor } from "@/catalog";
import { Button } from "@/components/ui/button";
import { labels } from "@/i18n";

function FallbackIcon({ item, large = false }: { item: Package; large?: boolean }) {
    const remote = metadataFor(React.useContext(CatalogContext), item)?.icon;
    const [failed, fail] = useState("");
    const onError = useCallback(() => fail(remote ?? ""), [remote]);
    const Icon = item.cask ? AppWindow : Box;
    if (remote && failed !== remote) {
        return (
            <img
                loading="lazy"
                className={large ? "app-icon" : undefined}
                alt=""
                src={remote}
                referrerPolicy="no-referrer"
                onError={onError}
            />
        );
    }
    return large ? (
        <span className="symbol">
            <Icon />
        </span>
    ) : (
        <Icon />
    );
}

export function Artwork({ item, label }: { item: Package; label: string }) {
    const { id, cask, path } = item;
    const [media, show] = useState<[string | null | undefined, string[]]>([undefined, []]);
    const [selected, select] = useState<number | null>(null);
    const cycle = useCallback(
        () => select((i) => (i === null ? 0 : i + 1 < media[1].length ? i + 1 : null)),
        [media],
    );
    useEffect(() => {
        let active = true;
        const timer = setTimeout(() => {
            void invoke<[string | null, string[]]>("media", { id, cask, path })
                .then((data) => active && show(data))
                .catch(() => active && show([null, []]));
        }, 150);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [id, cask, path]);
    const Icon = cask ? AppWindow : Box;
    return (
        <>
            {selected !== null ? (
                <img className="capture" alt={label} src={media[1][selected]} />
            ) : media[0] ? (
                <img className="app-icon" src={media[0]} alt={item.name} />
            ) : media[0] === undefined && path ? (
                <span className="symbol">
                    <Icon />
                </span>
            ) : (
                <FallbackIcon item={item} large />
            )}
            {!!media[1].length && (
                <Button size="sm" variant="outline" onClick={cycle}>
                    {label} · {selected === null ? 1 : ((selected + 1) % media[1].length) + 1}
                </Button>
            )}
        </>
    );
}

const icons = new Map<string, string | null>();
let queue = Promise.resolve();
export function RowIcon({ item }: { item: Package }) {
    const path = item.cask ? item.path : null;
    const [url, set] = useState(path ? icons.get(path) : null);
    const ref = React.useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (
            !path ||
            !ref.current ||
            icons.has(path) ||
            typeof IntersectionObserver === "undefined"
        ) {
            return undefined;
        }
        let active = true;
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) {
                return;
            }
            observer.disconnect();
            queue = queue.then(async () => {
                if (!active) {
                    return undefined;
                }
                if (!icons.has(path)) {
                    const data = await invoke<string | null>("app_icon", { path }).catch(
                        () => null,
                    );
                    if (icons.size >= 300) {
                        icons.delete(icons.keys().next().value ?? "");
                    }
                    icons.set(path, data);
                }
                if (active) {
                    set(icons.get(path));
                }
                return undefined;
            });
        });
        observer.observe(ref.current);
        return () => {
            active = false;
            observer.disconnect();
        };
    }, [path]);
    const Icon = item.cask ? AppWindow : Box;
    return (
        <span ref={ref} className="symbol">
            {url ? (
                <img alt="" src={url} />
            ) : url === undefined && path ? (
                <Icon />
            ) : (
                <FallbackIcon item={item} />
            )}
        </span>
    );
}

export function LocalInfo({
    id,
    lang,
    showVersion,
}: {
    id: string;
    lang: number;
    showVersion: boolean;
}) {
    const [info, set] = useState<[number | null, string | null]>();
    useEffect(() => {
        let active = true;
        const timer = setTimeout(() => {
            void invoke<[number | null, string | null]>("local_info", { id })
                .then((data) => active && set(data))
                .catch(() => false);
        }, 350);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [id]);
    if (!info) {
        return null;
    }
    const [kb, version] = info;
    return (
        <>
            {showVersion && version && (
                <>
                    <dt>{labels.bundleVersion[lang]}</dt>
                    <dd>{version}</dd>
                </>
            )}
            {typeof kb === "number" && (
                <>
                    <dt>{labels.diskUsage[lang]}</dt>
                    <dd>
                        {new Intl.NumberFormat(["en", "ru", "uk"][lang], {
                            style: "unit",
                            unit: kb >= 1048576 ? "gigabyte" : "megabyte",
                            maximumFractionDigits: 2,
                        }).format((kb * 1024) / (kb >= 1048576 ? 1e9 : 1e6))}
                    </dd>
                </>
            )}
        </>
    );
}

export function Source({ item, lang }: { item: Package; lang: number }) {
    if (!item.cask || !item.host) {
        return null;
    }
    const github = /(^|\.)(github\.com|githubusercontent\.com)$/iu.test(item.host);
    const Icon = github ? GitBranch : Globe;
    return (
        <span className="source-tag" title={labels.downloadSource[lang] + " · " + item.host}>
            <Icon />
            {github ? "GitHub" : labels.direct[lang]}
        </span>
    );
}
