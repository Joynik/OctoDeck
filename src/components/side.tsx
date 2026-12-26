import * as React from "react";

export type SideProps = {
    side: boolean;
    drag: React.PointerEventHandler<HTMLDivElement>;
    reveal: () => void;
};
export function Side({
    activity,
    drag,
    label,
    children,
}: {
    activity?: string;
    drag: SideProps["drag"];
    label: string;
    children: React.ReactNode;
}) {
    return (
        <aside aria-label={label}>
            <div className="grip" data-side="1" onPointerDown={drag} />
            {activity && (
                <div className="side-progress">
                    <progress className="sr-only" aria-label={activity} />
                </div>
            )}
            {children}
        </aside>
    );
}
