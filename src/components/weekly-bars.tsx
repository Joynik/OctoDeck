import * as React from "react";

export function WeeklyBars({ weekly, locale }: { weekly: number[]; locale: string }) {
    return (
        <div className="flex h-12 items-end gap-1 my-2">
            {weekly.map((value, index) => (
                <span
                    key={String(index) + ":" + value}
                    className="flex-1 rounded-sm bg-primary/60"
                    title={value.toLocaleString(locale)}
                    style={barHeight(value, weekly)}
                />
            ))}
        </div>
    );
}
function barHeight(value: number, weekly: number[]) {
    return { height: Math.max(2, (100 * value) / Math.max(1, ...weekly)) + "%" };
}
