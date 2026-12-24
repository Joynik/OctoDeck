import * as React from "react";

type Props = { title: string; count?: number; children?: React.ReactNode };

export function PageHeader({ title, count, children }: Props) {
    return (
        <div className="bar page-header">
            <h1 title={title}>{title}</h1>
            {count !== undefined && <small>{count}</small>}
            {children}
        </div>
    );
}
