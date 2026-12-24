import * as React from "react";

import { usePreference } from "@/appearance";
import { labels } from "@/i18n";
import { save, saved } from "@/preferences";

import Choice, { Segments } from "./choice";
import { Checkbox } from "./ui/checkbox";

const limits = [50, 100, 250, 500, 1000];
const ages = [0, 30, 90, 180, 365];
export function HistorySettings({ lang }: { lang: number }) {
    const [auto, change] = usePreference("autoSnapshot", 2);
    const toggle = React.useCallback(() => change(1 - auto), [auto, change]);
    const [limit, count] = React.useState(() => limits.indexOf(saved("historyLimit")));
    const [age, days] = React.useState(() => ages.indexOf(saved("historyDays")));
    const changeCount = React.useCallback((i: number) => {
        count(i);
        save("historyLimit", limits[i]);
    }, []);
    const changeAge = React.useCallback((i: number) => {
        days(i);
        save("historyDays", ages[i]);
    }, []);
    const options = React.useMemo(
        () => ages.map((n) => (n ? n + " " + labels.days[lang] : labels.noExpiry[lang])),
        [lang],
    );
    return (
        <>
            <h2>{labels.history[lang]}</h2>
            <div className="setting">
                {labels.historyLimit[lang]}
                <Segments
                    label={labels.historyLimit[lang]}
                    value={limit}
                    options={counts}
                    change={changeCount}
                />
            </div>
            <div className="setting">
                {labels.historyDays[lang]}
                <Choice
                    label={labels.historyDays[lang]}
                    value={age}
                    options={options}
                    change={changeAge}
                />
            </div>
            <label className="setting">
                {labels.autoSnapshot[lang]}
                <Checkbox checked={!!auto} onCheckedChange={toggle} />
            </label>
            <p className="muted">{labels.historyPolicy[lang]}</p>
        </>
    );
}
const counts = limits.map(String);
