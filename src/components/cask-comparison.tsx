import * as React from "react";

import { installedVersion, type Package } from "@/brew-package";
import { labels } from "@/i18n";
import { sameCaskRelease } from "@/update-policy";

import { Checkbox } from "./ui/checkbox";

export function CaskComparison({
    item,
    lang,
    releaseOnly,
    toggle,
}: {
    item: Package;
    lang: number;
    releaseOnly: boolean;
    toggle: (item: Package) => void;
}) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const change = React.useCallback(() => toggle(item), [item, toggle]);
    const comma = item.latest.indexOf(",");
    const matches = sameCaskRelease(item);
    return (
        <div className="manual-update">
            {(item.possible_update || item.ignoredBuildUpdate) && (
                <>
                    <dl>
                        <dt>
                            {t(
                                item.app_version?.version
                                    ? "caskApp"
                                    : item.app_version?.build
                                      ? "appBuild"
                                      : "current",
                            )}
                        </dt>
                        <dd>{installedVersion(item)}</dd>
                        <dt>Homebrew</dt>
                        <dd>
                            {comma > 0 && (matches || releaseOnly) ? (
                                <>
                                    {item.latest.slice(0, comma)}
                                    <span
                                        className={releaseOnly ? "muted line-through" : "caution"}
                                    >
                                        {item.latest.slice(comma)}
                                    </span>
                                </>
                            ) : (
                                item.latest
                            )}
                        </dd>
                    </dl>
                    <strong
                        aria-live="polite"
                        className={item.ignoredBuildUpdate ? "good" : "caution"}
                    >
                        {t(item.ignoredBuildUpdate ? "matchingVersions" : "possibleUpdate")}
                    </strong>
                    {item.possible_update && <p>{t(matches ? "caskBuildHint" : "possibleHint")}</p>}
                </>
            )}
            <label>
                <Checkbox
                    aria-label={t("caskReleaseOnly")}
                    checked={releaseOnly}
                    onCheckedChange={change}
                />
                {t("caskReleaseOnly")}
            </label>
            <small>{t("caskReleaseOnlyHint")}</small>
        </div>
    );
}
