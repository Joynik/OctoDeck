import * as React from "react";

// A single delegated hint works for virtualized rows and portals.
export function KeyboardHint() {
    const [hint, show] = React.useState<{ title: string; style: React.CSSProperties }>();
    React.useEffect(() => {
        let keyboard = false;
        let timer: number | undefined;
        let hovered: HTMLElement | undefined;
        let title = "";
        const close = () => {
            window.clearTimeout(timer);
            if (hovered && title && !hovered.hasAttribute("title")) {
                hovered.title = title;
            }
            hovered = undefined;
            title = "";
            show(undefined);
        };
        const pointer = () => {
            keyboard = false;
            close();
        };
        const key = (event: KeyboardEvent) => {
            keyboard = true;
            if (event.key === "Escape") {
                close();
            }
        };
        const display = (target: HTMLElement, text = target.title) => {
            if (!target.isConnected || !text) {
                return;
            }
            const rect = target.getBoundingClientRect();
            const below = rect.top < 72;
            const half = Math.min(150, window.innerWidth / 2);
            show({
                title: text,
                style: {
                    left: Math.min(
                        window.innerWidth - half,
                        Math.max(half, rect.left + rect.width / 2),
                    ),
                    top: below ? rect.bottom + 6 : rect.top - 6,
                    transform: below ? "translateX(-50%)" : "translate(-50%, -100%)",
                },
            });
        };
        const focus = (event: FocusEvent) => {
            if (keyboard && event.target instanceof HTMLElement) {
                display(event.target);
            }
        };
        const hover = (event: PointerEvent) => {
            if (
                event.pointerType === "touch" ||
                !(event.target instanceof Element) ||
                hovered?.contains(event.target)
            ) {
                return;
            }
            const target = event.target.closest("[title]");
            if (!(target instanceof HTMLElement)) {
                return;
            }
            close();
            hovered = target;
            title = target.title;
            target.removeAttribute("title");
            timer = window.setTimeout(() => {
                if (hovered === target && target.isConnected) {
                    display(target, title);
                }
            }, 350);
        };
        const leave = (event: PointerEvent) => {
            if (
                hovered &&
                (!(event.relatedTarget instanceof Node) || !hovered.contains(event.relatedTarget))
            ) {
                close();
            }
        };
        const events = new AbortController();
        const options = { capture: true, signal: events.signal };
        document.addEventListener("pointerover", hover, options);
        document.addEventListener("pointerout", leave, options);
        document.addEventListener("keydown", key, options);
        document.addEventListener("pointerdown", pointer, options);
        document.addEventListener("focusin", focus, options);
        document.addEventListener("focusout", close, options);
        document.addEventListener("scroll", close, options);
        window.addEventListener("resize", close, options);
        window.addEventListener("blur", close, options);
        return () => {
            events.abort();
            close();
        };
    }, []);
    return hint ? (
        <div className="keyboard-hint" role="tooltip" style={hint.style}>
            {hint.title}
        </div>
    ) : null;
}
