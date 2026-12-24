import * as React from "react";

// Native titles cover pointer hover. Share one focus hint across virtualized rows and portals.
export function KeyboardHint() {
    const [hint, show] = React.useState<{ title: string; style: React.CSSProperties }>();
    React.useEffect(() => {
        let keyboard = false;
        const close = () => show(undefined);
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
        const focus = (event: FocusEvent) => {
            const target = event.target;
            if (!keyboard || !(target instanceof HTMLElement) || !target.title) {
                return;
            }
            const rect = target.getBoundingClientRect();
            const below = rect.top < 72;
            const half = Math.min(150, window.innerWidth / 2);
            show({
                title: target.title,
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
        const events = new AbortController();
        const options = { capture: true, signal: events.signal };
        document.addEventListener("keydown", key, options);
        document.addEventListener("pointerdown", pointer, options);
        document.addEventListener("focusin", focus, options);
        document.addEventListener("focusout", close, options);
        document.addEventListener("scroll", close, options);
        window.addEventListener("resize", close, options);
        window.addEventListener("blur", close, options);
        return () => events.abort();
    }, []);
    return hint ? (
        <div className="keyboard-hint" role="tooltip" style={hint.style}>
            {hint.title}
        </div>
    ) : null;
}
