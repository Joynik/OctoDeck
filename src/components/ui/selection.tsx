import * as React from "react";

import { labels } from "@/i18n";

import { type Manager, ManagerIcon } from "../managers";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table";

export function EmptyState({
    children,
    reset,
    label,
}: {
    children: React.ReactNode;
    reset?: () => void;
    label?: string;
}) {
    return (
        <output className="empty-state">
            {children}
            {reset && (
                <Button variant="outline" size="sm" onClick={reset}>
                    {label}
                </Button>
            )}
        </output>
    );
}
export function SelectionBar({
    lang,
    count,
    hidden = 0,
    outside = 0,
    clear,
    review,
    action,
    disabled,
    children,
}: {
    lang: number;
    count: number;
    hidden?: number;
    outside?: number;
    clear: () => void;
    review: React.MouseEventHandler<HTMLButtonElement>;
    action: string;
    disabled?: boolean;
    children?: React.ReactNode;
}) {
    return (
        <div className="selection-bar">
            {children}
            <output>
                <strong>
                    {labels.selected[lang]} · {count}
                </strong>
                {!!count && (
                    <small>
                        {hidden || outside
                            ? [
                                  hidden && labels.hiddenCount[lang] + " · " + hidden,
                                  outside && labels.otherPage[lang] + " · " + outside,
                              ]
                                  .filter(Boolean)
                                  .join(" / ")
                            : labels.allVisible[lang]}
                    </small>
                )}
            </output>
            <div className="action-end">
                <Button variant="ghost" size="sm" disabled={!count} onClick={clear}>
                    {labels.clear[lang]}
                </Button>
                <Button onClick={review} disabled={!count || disabled}>
                    {action} · {count}
                </Button>
            </div>
        </div>
    );
}
export function ItemName({
    manager,
    original,
    name,
    source,
}: {
    manager: Manager;
    original: boolean;
    name: string;
    source?: string;
}) {
    return (
        <div className="item-name">
            <ManagerIcon manager={manager} original={original} />
            <div>
                <strong>{name}</strong>
                {source && <small>{source}</small>}
            </div>
        </div>
    );
}

type ColumnProps = {
    lang: number;
    children: React.ReactNode;
    fourth?: string;
    last?: string;
    selectLabel: string;
    checked: React.ComponentProps<typeof Checkbox>["checked"];
    disabled?: boolean;
    onToggle: () => void;
    target?: string;
};
export function PackageTable({
    lang,
    children,
    fourth,
    last,
    selectLabel,
    checked,
    disabled,
    onToggle,
    target,
}: ColumnProps) {
    return (
        <Table className="work-table">
            <TableHeader>
                <TableRow>
                    <TableHead className="check-cell">
                        <Checkbox
                            aria-label={selectLabel}
                            checked={checked}
                            disabled={disabled}
                            onClick={onToggle}
                        />
                    </TableHead>
                    <TableHead>{labels.name[lang]}</TableHead>
                    <TableHead>{labels.current[lang]}</TableHead>
                    <TableHead>{target ?? labels.latest[lang]}</TableHead>
                    {fourth && <TableHead className="state-column">{fourth}</TableHead>}
                    {last && <TableHead>{last}</TableHead>}
                </TableRow>
            </TableHeader>
            <TableBody>{children}</TableBody>
        </Table>
    );
}
export function PackageLine({
    id,
    checked,
    disabled,
    onToggle,
    name,
    manager,
    original,
    source,
    current,
    latest,
    kind,
    hint,
    children,
}: {
    id: string;
    checked: boolean;
    disabled?: boolean;
    onToggle: React.MouseEventHandler<HTMLButtonElement>;
    name: string;
    manager: Manager;
    original: boolean;
    source?: string;
    current: string;
    latest: string;
    kind?: React.ReactNode;
    hint?: string;
    children?: React.ReactNode;
}) {
    return (
        <TableRow className="maintenance-row" data-state={checked ? "selected" : undefined}>
            <TableCell className="check-cell">
                <Checkbox
                    value={id}
                    aria-label={name}
                    checked={checked}
                    disabled={disabled}
                    onClick={onToggle}
                />
            </TableCell>
            <TableCell>
                <ItemName manager={manager} original={original} name={name} source={source} />
            </TableCell>
            <TableCell>{current || "—"}</TableCell>
            <TableCell>
                <strong>{latest || "—"}</strong>
            </TableCell>
            {kind !== undefined && (
                <TableCell>
                    {kind}
                    {hint && <small>{hint}</small>}
                </TableCell>
            )}
            {children !== undefined && <TableCell>{children}</TableCell>}
        </TableRow>
    );
}
export function PageControls({
    lang,
    page,
    total,
    size,
    change,
}: {
    lang: number;
    page: number;
    total: number;
    size: number;
    change: (p: number) => void;
}) {
    const prev = React.useCallback(() => change(page - 1), [change, page]);
    const next = React.useCallback(() => change(page + 1), [change, page]);
    if (total <= size) {
        return null;
    }
    return (
        <div className="action-end">
            <Button size="sm" variant="outline" disabled={!page} onClick={prev}>
                {labels.prev[lang]}
            </Button>
            <span>
                {page * size + 1}–{Math.min(total, (page + 1) * size)} / {total}
            </span>
            <Button
                size="sm"
                variant="outline"
                disabled={(page + 1) * size >= total}
                onClick={next}
            >
                {labels.next[lang]}
            </Button>
        </div>
    );
}
