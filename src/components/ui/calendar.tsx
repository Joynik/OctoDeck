import * as React from "react";
import { DayPicker } from "react-day-picker";
import type { Matcher } from "react-day-picker";
import { ru } from "react-day-picker/locale/ru";
import { uk } from "react-day-picker/locale/uk";
type Props = { lang: number; selected?: Date; disabled?: Matcher; pick: (date?: Date) => void };
export default function Calendar({ lang, selected, disabled, pick }: Props) {
    return (
        <DayPicker
            mode="single"
            locale={[undefined, ru, uk][lang]}
            selected={selected}
            defaultMonth={selected}
            onSelect={pick}
            disabled={disabled}
        />
    );
}
