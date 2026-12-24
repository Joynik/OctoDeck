import * as React from "react";

import { usePreference } from "@/appearance";
import { labels } from "@/i18n";

import { Segments } from "./choice";
const modes = ["offCheck", "onFocus", "hourly", "daily"] as const;
function Interval({
    name,
    lang,
}: {
    name: "appCheck" | "catalogCheck" | "packageCheck";
    lang: number;
}) {
    const [value, set] = usePreference(name, modes.length);
    const options = React.useMemo(() => modes.map((k) => labels[k][lang]), [lang]);
    return (
        <div className="setting">
            {labels[name][lang]}
            <Segments label={labels[name][lang]} options={options} value={value} change={set} />
        </div>
    );
}
export function CheckSettings({ lang }: { lang: number }) {
    const [reinstall, set] = usePreference("caskReinstall", 2);
    const change = React.useCallback(() => set(1 - reinstall), [set, reinstall]);
    return (
        <>
            <h2>{labels.updates[lang]}</h2>
            <p>{labels.checkHint[lang]}</p>
            <Interval name="appCheck" lang={lang} />
            <Interval name="catalogCheck" lang={lang} />
            <Interval name="packageCheck" lang={lang} />
            <label className="setting">
                {labels.caskReinstall[lang]}
                <Checkbox checked={!!reinstall} onCheckedChange={change} />
            </label>
        </>
    );
}
import { Checkbox } from "./ui/checkbox";
