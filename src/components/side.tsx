import * as React from "react";

export type SideProps = {
    side: boolean;
    drag: React.PointerEventHandler<HTMLDivElement>;
    reveal: () => void;
};
export function Side({
    drag,
    label,
    children,
}: {
    drag: SideProps["drag"];
    label: string;
    children: React.ReactNode;
}) {
    return (
        <aside aria-label={label}>
            <div className="grip" data-side="1" onPointerDown={drag} />
            {children}
        </aside>
    );
}
