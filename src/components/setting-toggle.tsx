import * as React from "react";

import { Checkbox } from "./ui/checkbox";

type Props = Pick<
    React.ComponentProps<typeof Checkbox>,
    "value" | "checked" | "disabled" | "onClick"
> & {
    label: string;
    hint: string;
    group?: string;
};

export function SettingToggle({ label, hint, group, ...props }: Props) {
    return (
        <label className="setting">
            <span>
                {label}
                <small>{hint}</small>
            </span>
            <Checkbox aria-label={group ? group + " · " + label : label} {...props} />
        </label>
    );
}
