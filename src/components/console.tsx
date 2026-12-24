import { invoke } from "@tauri-apps/api/core";
import { ChevronUp, LoaderCircle } from "lucide-react";
import { Popover } from "radix-ui";
import * as React from "react";
import { useEffect, useState } from "react";

import { labels } from "@/i18n";
import type { Activity } from "@/operation-types";

import { type Manager, managers } from "./managers";
import { Button } from "./ui/button";
export function modelProgress(line: string) {
    try {
        const { completed, total, status } = JSON.parse(line);
        if (typeof status !== "string") {
            return null;
        }
        const percent =
            Number.isFinite(completed) && Number.isFinite(total) && total > 0
                ? Math.min(100, Math.max(0, Math.floor((completed * 100) / total)))
                : null;
        return { status, percent };
    } catch {
        return null;
    }
}

export function Console({
    lang,
    manager,
    job,
}: {
    lang: number;
    manager: Manager;
    job?: { title: string };
}) {
    const [open, toggle] = useState(false);
    const view = React.useRef<HTMLPreElement>(null);
    const follow = React.useRef(true);
    const [activity, update] = useState<Activity>();
    useEffect(() => {
        let mounted = true;
        let timer: number | undefined;
        const poll = async () => {
            const data = await invoke<Activity>("activity", {
                liveOnly: true,
                tailOnly: !open,
            }).catch(() => undefined);
            if (mounted) {
                update(data);
                timer = window.setTimeout(poll, 500);
            }
        };
        void poll();
        return () => {
            mounted = false;
            window.clearTimeout(timer);
        };
    }, [open]);
    const command = activity?.[1];
    const batch = activity?.[3];
    const lines = command ? activity?.[2] : undefined;
    const layer = command?.startsWith("ollama pull ") ? modelProgress(lines?.at(-1) ?? "") : null;
    const output = open ? lines?.join("\n") : undefined;
    useEffect(() => {
        const el = view.current;
        if (el && open && output && follow.current) {
            el.scrollTop = el.scrollHeight;
        }
    }, [open, output]);
    const scroll = React.useCallback((event: React.UIEvent<HTMLPreElement>) => {
        const el = event.currentTarget;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 16;
    }, []);
    const closeTimer = React.useRef<number | undefined>(undefined);
    const cancelClose = React.useCallback(() => window.clearTimeout(closeTimer.current), []);
    useEffect(() => cancelClose, [cancelClose]);
    const show = React.useCallback(() => {
        cancelClose();
        toggle(true);
    }, [cancelClose]);
    const hide = React.useCallback(() => {
        cancelClose();
        closeTimer.current = window.setTimeout(() => toggle(false), 220);
    }, [cancelClose]);
    const keepFocus = React.useCallback((event: Event) => event.preventDefault(), []);
    const name = labels.console[lang];
    const title = command || job?.title || labels.running[lang];
    return (
        <>
            <div className="command-strip">
                <LoaderCircle className="animate-spin" />
                <b>{managers[manager][0]}</b>
                {batch && (
                    <span>
                        {batch[0]} / {batch[1]}
                    </span>
                )}
                <code title={title}>{title}</code>
                {layer && (
                    <span>
                        {layer.status}{" "}
                        {layer.percent !== null && (
                            <>
                                · {labels.modelLayer[lang]} {layer.percent}%
                            </>
                        )}
                    </span>
                )}
                <Popover.Root open={open} onOpenChange={toggle}>
                    <Popover.Trigger asChild>
                        <Button
                            variant="ghost"
                            size="icon"
                            aria-label={name}
                            onMouseEnter={show}
                            onMouseLeave={hide}
                        >
                            <ChevronUp />
                        </Button>
                    </Popover.Trigger>
                    <Popover.Portal>
                        <Popover.Content
                            className="popup command-output"
                            onMouseEnter={cancelClose}
                            onMouseLeave={hide}
                            onOpenAutoFocus={keepFocus}
                            onCloseAutoFocus={keepFocus}
                            side="top"
                            align="end"
                            sideOffset={8}
                            collisionPadding={12}
                            aria-label={name}
                        >
                            <strong>
                                {name} · {managers[manager][0]}
                            </strong>
                            <pre ref={view} onScroll={scroll}>
                                {command ? "$ " + command : title}
                                {"\n"}
                                {output || "…"}
                            </pre>
                        </Popover.Content>
                    </Popover.Portal>
                </Popover.Root>
            </div>
            {layer && layer.percent !== null && (
                <progress aria-label={labels.modelLayer[lang]} max={100} value={layer.percent} />
            )}
        </>
    );
}
