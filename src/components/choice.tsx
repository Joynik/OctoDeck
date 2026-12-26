import * as React from "react";
import { useCallback } from "react";

import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

import { Button } from "./ui/button";
type ChoiceProps = {
    label: string;
    options: readonly string[];
    value: number;
    change: (v: number) => void;
};
export function ToggleGroup({
    label,
    children,
    className = "tabs",
}: {
    label: string;
    children: React.ReactNode;
    className?: string;
}) {
    const move = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
        if (
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)
        ) {
            return;
        }
        const buttons = Array.from(
            e.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"),
        );
        const index = buttons.findIndex((button) => button === e.target);
        if (index < 0) {
            return;
        }
        e.preventDefault();
        const next =
            e.key === "Home"
                ? 0
                : e.key === "End"
                  ? buttons.length - 1
                  : (index + (e.key === "ArrowLeft" ? -1 : 1) + buttons.length) % buttons.length;
        buttons[next].focus();
        if (index !== next) {
            buttons[next].click();
        }
    }, []);
    return (
        <div role="toolbar" tabIndex={-1} className={className} aria-label={label} onKeyDown={move}>
            {children}
        </div>
    );
}
export function Segments({
    label,
    options,
    value,
    change,
    navigation,
}: ChoiceProps & { navigation?: boolean }) {
    const choose = useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => change(Number(event.currentTarget.value)),
        [change],
    );
    return (
        <ToggleGroup className={navigation ? "tabs" : "segments"} label={label}>
            {options.map((name, index) => (
                <Button
                    key={name}
                    variant="ghost"
                    size="sm"
                    value={index}
                    aria-pressed={value === index}
                    onClick={choose}
                >
                    {name}
                </Button>
            ))}
        </ToggleGroup>
    );
}
export default function Choice({ label, options, value, change }: ChoiceProps) {
    const choose = useCallback((v: string) => change(Number(v)), [change]);
    return (
        <Select value={String(value)} onValueChange={choose}>
            <SelectTrigger title={label} aria-label={label}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                <SelectGroup>
                    {options.map((name, i) => (
                        <SelectItem key={name} value={String(i)}>
                            {name}
                        </SelectItem>
                    ))}
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}
