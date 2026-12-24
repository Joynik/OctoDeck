import * as React from "react";
export type Portion = { label: string; amount: number };
export function portionColor(index: number) {
    return [
        "var(--blue)",
        "light-dark(#28877f,#65c9b3)",
        "light-dark(#997333,#e3b56b)",
        "light-dark(#7663ac,#afa1e4)",
        "var(--quiet)",
    ][Math.min(index, 4)];
}
export function UsageRing({
    parts,
    caption,
    format,
}: {
    parts: Portion[];
    caption: string;
    format: (value: number) => string;
}) {
    const total = parts.reduce((sum, item) => sum + item.amount, 0);
    const segments = parts.map(({ amount, label }, i) => {
        const start = parts.slice(0, i).reduce((sum, item) => sum + item.amount, 0);
        const share = (amount / (total || 1)) * 100;
        return (
            <circle
                key={label}
                cx="60"
                cy="60"
                r="52"
                pathLength="100"
                stroke={portionColor(i)}
                strokeDasharray={
                    Math.max(0, share - (share === 100 ? 0 : Math.min(0.4, share * 0.2))) + " 100"
                }
                strokeDashoffset={(-100 * start) / (total || 1)}
            >
                <title>{label + " · " + format(amount)}</title>
            </circle>
        );
    });
    return (
        <div className="usage-ring">
            <svg viewBox="0 0 120 120" fill="none" aria-hidden="true">
                <circle cx="60" cy="60" r="52" stroke="var(--line)" />
                {segments}
            </svg>
            <div>
                <strong>{parts.length ? format(total) : "—"}</strong>
                <small>{caption}</small>
            </div>
        </div>
    );
}
