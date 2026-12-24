import * as React from "react";

import { colors, type useAppearance } from "@/appearance";
import { labels, languages } from "@/i18n";

import { About } from "./about";
import Choice from "./choice";
import { DiskAccess } from "./disk-access";
import { ManagerSettings } from "./manager-settings";
import { Button } from "./ui/button";
type Props = Omit<React.ComponentProps<typeof ManagerSettings>, "lang"> & {
    appearance: ReturnType<typeof useAppearance>;
};
export default function Settings({ appearance, ...managers }: Props) {
    const {
        lang,
        setLang,
        mode,
        setMode,
        accent,
        managerLabels,
        setManagerLabels,
        managerIcons,
        setManagerIcons,
        density,
        setDensity,
        font,
        setFont,
        fontSize,
        setSize,
        motion,
        setMotion,
        chooseAccent,
    } = appearance;
    const t = (k: keyof typeof labels) => labels[k][lang];
    const modes = React.useMemo(
        () => [labels.system[lang], labels.light[lang], labels.dark[lang]],
        [lang],
    );
    return (
        <section>
            <h1>{t("settings")}</h1>
            <h2>{t("appearance")}</h2>
            <div className="setting">
                <span>{t("theme")}</span>{" "}
                <Choice label={t("theme")} value={mode} change={setMode} options={modes} />
            </div>
            <div className="setting">
                <span>
                    {t("accent")}
                    <small>{t(colors[accent])}</small>
                </span>{" "}
                <fieldset className="swatches" aria-label={t("accent")}>
                    {colors.map((c, i) => (
                        <Button
                            key={c}
                            variant="ghost"
                            size="icon"
                            aria-label={t(c)}
                            title={t(c)}
                            aria-pressed={accent === i}
                            value={i}
                            onClick={chooseAccent}
                        >
                            <span data-accent={c} />
                        </Button>
                    ))}
                </fieldset>
            </div>
            <h2>{t("interface")}</h2>
            {(
                [
                    [
                        "managerIcons",
                        managerIcons,
                        setManagerIcons,
                        [t("originalLogos"), "ToolAtlas"],
                    ],
                    [
                        "managerLabels",
                        managerLabels,
                        setManagerLabels,
                        [t("showLabels"), t("hide")],
                    ],
                    ["density", density, setDensity, [t("standard"), t("compact"), t("roomy")]],
                    ["font", font, setFont, [t("system"), "Helvetica Neue", "Menlo"]],
                    ["fontSize", fontSize, setSize, ["13 px", "12 px", "14 px", "15 px", "16 px"]],
                    [
                        "motion",
                        motion,
                        setMotion,
                        [t("both"), t("trace"), t("response"), t("offMotion")],
                    ],
                ] as const
            ).map(([name, value, change, options]) => (
                <div key={name} className="setting">
                    <span>{t(name)}</span>
                    <Choice label={t(name)} value={value} change={change} options={options} />
                </div>
            ))}
            <div className="setting">
                <span>{t("language")}</span>{" "}
                <Choice label={t("language")} value={lang} change={setLang} options={languages} />
            </div>

            <ManagerSettings {...managers} lang={lang} />
            <DiskAccess lang={lang} enabled={managers.enabled} />
            <About lang={lang} />
        </section>
    );
}
