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
export default function Choice({
    label,
    options,
    value,
    change,
}: {
    label: string;
    options: readonly string[];
    value: number;
    change: (v: number) => void;
}) {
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
