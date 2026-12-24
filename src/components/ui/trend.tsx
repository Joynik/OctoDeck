import * as React from "react";
export function Trend({ points }: { points: [number, number][] }) {
    if (points.length < 2) {
        return <span />;
    }
    const values = points.map((p) => p[1]);
    const low = Math.min(...values),
        high = Math.max(...values);
    const start = points[0][0],
        end = points.at(-1)![0];
    const line = points
        .map(([time, value]) =>
            [
                1 + (46 * (time - start)) / (end - start || 1),
                high === low ? 8 : 14 - (12 * (value - low)) / (high - low),
            ].join(","),
        )
        .join(" ");
    return (
        <svg className="trend" viewBox="0 0 48 16" aria-hidden="true">
            <polyline
                points={line}
                stroke="currentColor"
                strokeWidth="1.5"
                fill="none"
                strokeLinejoin="round"
            />
        </svg>
    );
}
