import { invoke } from "@tauri-apps/api/core";
import { AppWindow, Box, GitBranch, Globe } from "lucide-react";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import type { Package } from "@/brew-package";
import { CatalogContext, metadataFor } from "@/catalog";
import { Button } from "@/components/ui/button";
import { formatSize } from "@/format-size";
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
    const { id, cask, path, current: version } = item;
    const [count, setCount] = useState(0);
    const [icon, setIcon] = useState<string | null>();
    const [photo, show] = useState<string | null>(null);
    const [selected, select] = useState<number | null>(null);
    const cycle = useCallback(
        () => select((i) => (i === null ? 0 : i + 1 < count ? i + 1 : null)),
        [count],
    );
    useEffect(() => {
        let active = true;
        const timer = setTimeout(() => {
            if (cask && path) {
                void loadIcon(path, version).then((data) => {
                    if (active) {
                        setIcon(data);
                    }
                    return undefined;
                });
            }
        }, 150);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [cask, path, version]);
    useEffect(() => {
        let active = true;
        const timer = setTimeout(
            () => {
                void invoke<[number, string | null]>("media", { id, cask, index: selected })
                    .then(([n, data]) => {
                        if (active) {
                            setCount(n);
                            show(selected === null ? null : data);
                        }
                        return undefined;
                    })
                    .catch(() => {
                        if (active) {
                            setCount(0);
                            show(null);
                        }
                    });
            },
            selected === null ? 150 : 0,
        );
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [id, cask, selected]);
    const Icon = cask ? AppWindow : Box;
    return (
        <>
            {selected !== null && photo ? (
                <img className="capture" alt={label} src={photo} />
            ) : icon ? (
                <img className="app-icon" src={icon} alt={item.name} />
            ) : icon === undefined && path ? (
                <span className="symbol">
                    <Icon />
                </span>
            ) : (
                <FallbackIcon item={item} large />
            )}
            {!!count && (
                <Button size="sm" variant="outline" onClick={cycle}>
                    {label} · {selected === null ? 1 : ((selected + 1) % count) + 1}
                </Button>
            )}
        </>
    );
}

const requests = new Map<string, Promise<string | null>>();
function loadIcon(path: string, version: string) {
    const key = JSON.stringify([path, version]);
    const pending = requests.get(key);
    if (pending) {
        return pending;
    }
    const request = invoke<string | null>("app_icon", { path })
        .catch(() => null)
        .finally(() => requests.delete(key));
    requests.set(key, request);
    return request;
}
let queue = Promise.resolve();
export function RowIcon({ item }: { item: Package }) {
    const version = item.current;
    const path = item.cask ? item.path : null;
    const [url, set] = useState<string | null | undefined>(path ? undefined : null);
    const ref = React.useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (!path || !ref.current || typeof IntersectionObserver === "undefined") {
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
                const data = await loadIcon(path, version);
                if (active) {
                    set(data);
                }
                return undefined;
            });
        });
        observer.observe(ref.current);
        return () => {
            active = false;
            observer.disconnect();
        };
    }, [path, version]);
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
                    <dd>{formatSize(kb * 1024, lang)}</dd>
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
