import { ArrowLeft, LoaderCircle } from "lucide-react";
import * as React from "react";

import { Button } from "./button";

type Props = {
    title: string;
    count?: number;
    activity?: string;
    back?: () => void;
    backLabel?: string;
    children?: React.ReactNode;
};

export function PageHeader({ title, count, activity, back, backLabel, children }: Props) {
    return (
        <div className="bar page-header">
            {back && (
                <Button variant="ghost" size="icon" onClick={back} title={backLabel}>
                    <ArrowLeft />
                </Button>
            )}
            <h1 title={title}>{title}</h1>
            {count !== undefined && <small>{count}</small>}
            {activity !== undefined && (
                <output className="header-activity" aria-label={activity || undefined}>
                    {activity && <LoaderCircle aria-label={activity} className="animate-spin" />}
                </output>
            )}
            {children}
        </div>
    );
}
