import * as React from "react";
import { useCallback, useMemo, useState } from "react";

import { save, saved } from "@/preferences";

import { usePreference } from "./appearance";

function track(px: number, vw: number) {
    return "min(" + px + "px," + vw + "vw)";
}
export function usePanelLayout() {
    const [left, setLeft] = usePreference("collapse", 2);
    const [hideRight, setRight] = usePreference("hideRight", 2);
    const [widths, resize] = useState(() => saved("widths"));
    const drag = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            const i = Number(e.currentTarget.dataset.side);
            const start = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
            const el = e.currentTarget;
            const shell = el.closest<HTMLElement>(".shell");
            let finalWidths = widths;
            const move = (event: PointerEvent) => {
                if (event.buttons !== 1) {
                    return;
                }
                const w = [...widths];
                w[i] = Math.max(
                    i ? 308 : 190,
                    Math.min(i ? 475 : 275, widths[i] + (event.clientX - start) * (i ? -1 : 1)),
                );
                // Preview only the grid track. Commit a single React update on release.
                shell?.style.setProperty(i ? "--right" : "--left", track(w[i], i ? 32 : 21));
                finalWidths = w;
            };
            el.addEventListener("pointermove", move);
            el.addEventListener(
                "lostpointercapture",
                () => {
                    el.removeEventListener("pointermove", move);
                    if (finalWidths !== widths) {
                        resize(finalWidths);
                        save("widths", finalWidths);
                    }
                },
                { once: true },
            );
        },
        [widths],
    );
    const collapse = useCallback(() => setLeft(1 - left), [setLeft, left]);
    const toggleDetails = useCallback(() => setRight(1 - hideRight), [hideRight, setRight]);
    return { left, hideRight, setRight, drag, collapse, toggleDetails, widths };
}
export function usePanelWidths(left: number, side: boolean, widths: number[]) {
    return useMemo<React.CSSProperties & Record<"--left" | "--right", string>>(
        () => ({
            "--left": left ? "54px" : track(widths[0], 21),
            "--right": side ? track(widths[1], 32) : "0px",
        }),
        [side, left, widths],
    );
}
