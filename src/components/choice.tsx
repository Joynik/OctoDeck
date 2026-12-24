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
export function Segments({ label, options, value, change }: ChoiceProps) {
    const choose = useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => change(Number(event.currentTarget.value)),
        [change],
    );
    return (
        <fieldset className="segments" aria-label={label}>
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
        </fieldset>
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
