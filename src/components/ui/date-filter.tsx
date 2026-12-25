import { CalendarDays } from "lucide-react";
import { Popover } from "radix-ui";
import * as React from "react";

import { labels } from "@/i18n";

import { Button } from "./button";

const loadCalendar = () => import("./calendar");
const Calendar = React.lazy(loadCalendar);
function preload() {
    void loadCalendar().catch(() => undefined);
}
export function day(date: Date) {
    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
    ].join("-");
}

const localDate = (value: string) => new Date(value + "T00:00:00");
type Props = {
    lang: number;
    value: string;
    label: string;
    min?: string;
    max?: string;
    change: (value: string) => void;
};
export function DateFilter({ value, lang, label, min, max, change }: Props) {
    const [open, setOpen] = React.useState(false);
    const selected = value ? localDate(value) : undefined;
    const pick = React.useCallback(
        (date?: Date) => {
            if (date || (!min && !max)) {
                change(date ? day(date) : "");
            }
            setOpen(false);
        },
        [change, min, max],
    );
    const clear = React.useCallback(() => pick(), [pick]);
    const disabled = React.useMemo(
        () => (min ? { before: localDate(min) } : max ? { after: localDate(max) } : undefined),
        [min, max],
    );
    return (
        <Popover.Root open={open} onOpenChange={setOpen}>
            <Popover.Trigger asChild>
                <Button
                    onFocus={preload}
                    onPointerEnter={preload}
                    className="date-filter"
                    variant="outline"
                >
                    <CalendarDays />
                    {label}
                    {selected &&
                        " · " + selected.toLocaleDateString(["en-US", "ru-RU", "uk-UA"][lang])}
                </Button>
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Content
                    className="date-picker"
                    align="start"
                    sideOffset={6}
                    collisionPadding={10}
                    aria-label={label}
                >
                    <React.Suspense fallback={labels.loading[lang]}>
                        <Calendar lang={lang} selected={selected} disabled={disabled} pick={pick} />
                    </React.Suspense>
                    {!min && !max && selected && (
                        <Button variant="ghost" onClick={clear}>
                            {labels.clear[lang]}
                        </Button>
                    )}
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
