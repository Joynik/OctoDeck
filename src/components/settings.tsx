import {
    ArrowDown,
    ArrowUp,
    Boxes,
    FolderOpen,
    GitBranch,
    HardDrive,
    History,
    Info,
    ListOrdered,
    Palette,
    PanelsTopLeft,
    Shield,
    Tags,
} from "lucide-react";
import * as React from "react";

import { colors, optionalFields, optionalSections, type useAppearance } from "@/appearance";
import { labels, languages } from "@/i18n";

import { About } from "./about";
import { TagSettings } from "./annotations";
import { CheckSettings } from "./check-settings";
import Choice from "./choice";
import { DiskAccess } from "./disk-access";
import { GitHubSettings } from "./github";
import { HistorySettings } from "./history-settings";
import { LocalPaths } from "./local-paths";
import { ManagerSettings } from "./manager-settings";
import { ecosystemName, ecosystems, type Group, managers as providers } from "./managers";
import { SecuritySettings } from "./security-settings";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";

const sections = [
    ["managerSections", Boxes, ["checkManagers"]],
    ["managerOrder", ListOrdered, []],
    ["appearance", Palette, ["theme", "accent"]],
    [
        "interface",
        PanelsTopLeft,
        [
            "managerIcons",
            "managerLabels",
            "installMode",
            "density",
            "font",
            "fontSize",
            "motion",
            "language",
        ],
    ],
    ["details", Tags, optionalFields],
    ["sidebarSections", PanelsTopLeft, optionalSections],
    ["tags", Tags, ["newTag"]],
    ["security", Shield, ["authHint", "quarantine"]],
    ["github", GitBranch, ["githubCli"]],
    ["updates", History, ["appCheck", "catalogCheck", "packageCheck", "caskReinstall"]],
    ["history", History, ["historyLimit", "historyDays", "autoSnapshot"]],
    ["localPaths", FolderOpen, ["appFolder"]],
    ["diskAccess", HardDrive, ["diskAuto"]],
    ["aboutApp", Info, ["feedback", "version"]],
] as const;
type Page = (typeof sections)[number][0];
type Props = Omit<React.ComponentProps<typeof ManagerSettings>, "lang"> & {
    pathChanged: (key: string) => void;
    changeSection: React.MouseEventHandler<HTMLButtonElement>;
    reorder: (groups: Group[]) => void;
    appearance: ReturnType<typeof useAppearance>;
};
export default function Settings({
    pathChanged,
    appearance,
    changeSection,
    reorder,
    ...managers
}: Props) {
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
    const order = React.useMemo(() => ecosystems(managers.enabled), [managers.enabled]);
    const move = React.useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            const index = Number(event.currentTarget.value);
            const to = index + Number(event.currentTarget.dataset.step);
            if (to >= 0 && to < order.length) {
                const next = order.slice();
                next.splice(to, 0, ...next.splice(index, 1));
                reorder(next);
            }
        },
        [order, reorder],
    );
    const [selected, select] = React.useState<Page>("managerSections");
    const [query, search] = React.useState("");
    const term = query.trim().toLowerCase();
    const matches = sections.filter(([page, , fields]) => {
        if (!term || [page, ...fields].some((k) => t(k).toLowerCase().includes(term))) {
            return true;
        }
        return (
            page === "managerSections" &&
            Object.values(providers).some((names) => names[0].toLowerCase().includes(term))
        );
    });
    const page = matches.find(([key]) => key === selected)?.[0] ?? matches[0]?.[0];
    const find = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => search(e.currentTarget.value),
        [],
    );
    const choose = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => select(e.currentTarget.value as Page),
        [],
    );
    return (
        <>
            <nav className="settings-nav" aria-label={t("settings")}>
                <h1>{t("settings")}</h1>
                <Input
                    type="search"
                    value={query}
                    onChange={find}
                    aria-label={t("settingsSearch")}
                    placeholder={t("settingsSearch")}
                />
                {matches.map(([key, Icon]) => (
                    <Button
                        key={key}
                        variant="ghost"
                        onClick={choose}
                        value={key}
                        aria-current={page === key ? "page" : undefined}
                    >
                        <Icon />
                        {t(key)}
                    </Button>
                ))}
            </nav>
            <section key={page}>
                {!page && <p>{t("empty")}</p>}
                {page === "appearance" && (
                    <>
                        <h2>{t("appearance")}</h2>
                        <div className="setting">
                            <span>{t("theme")}</span>{" "}
                            <Choice
                                label={t("theme")}
                                value={mode}
                                change={setMode}
                                options={modes}
                            />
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
                    </>
                )}
                {page === "interface" && (
                    <>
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
                                [
                                    "installMode",
                                    appearance.installMode,
                                    appearance.setInstallMode,
                                    [
                                        t("all"),
                                        t("hideDependencies"),
                                        t("explicitInstall"),
                                        t("dependency"),
                                    ],
                                ],
                                [
                                    "density",
                                    density,
                                    setDensity,
                                    [t("standard"), t("compact"), t("roomy")],
                                ],
                                ["font", font, setFont, [t("system"), "Helvetica Neue", "Menlo"]],
                                [
                                    "fontSize",
                                    fontSize,
                                    setSize,
                                    ["13 px", "12 px", "14 px", "15 px", "16 px"],
                                ],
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
                                <Choice
                                    label={t(name)}
                                    value={value}
                                    change={change}
                                    options={options}
                                />
                            </div>
                        ))}
                        <div className="setting">
                            <span>{t("language")}</span>{" "}
                            <Choice
                                label={t("language")}
                                value={lang}
                                change={setLang}
                                options={languages}
                            />
                        </div>
                    </>
                )}
                {page === "tags" && <TagSettings lang={lang} />}
                {(page === "sidebarSections" || page === "details") && (
                    <>
                        <h2>{t(page)}</h2>
                        {(page === "details" ? optionalFields : optionalSections).map((key) => (
                            <label className="setting" key={key}>
                                <span>{t(key)}</span>
                                <Checkbox
                                    aria-label={t(key)}
                                    checked={!appearance.hidden.includes(key)}
                                    value={key}
                                    onClick={changeSection}
                                />
                            </label>
                        ))}
                    </>
                )}
                {page === "managerOrder" && (
                    <>
                        <h2>{t("managerOrder")}</h2>
                        {order.map((group, index) => (
                            <div key={group} className="setting">
                                {ecosystemName(group)}
                                <div>
                                    {([-1, 1] as const).map((step) => (
                                        <Button
                                            key={step}
                                            variant="ghost"
                                            size="icon"
                                            title={
                                                t(step < 0 ? "moveUp" : "moveDown") +
                                                " · " +
                                                ecosystemName(group)
                                            }
                                            data-step={step}
                                            onClick={move}
                                            value={index}
                                            disabled={!order[index + step]}
                                        >
                                            {step < 0 ? <ArrowUp /> : <ArrowDown />}
                                        </Button>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </>
                )}
                {page === "security" && <SecuritySettings lang={lang} />}
                {page === "github" && (
                    <GitHubSettings
                        locked={managers.busy || managers.reserved.size > 0}
                        lang={lang}
                    />
                )}
                {page === "localPaths" && (
                    <LocalPaths
                        lang={lang}
                        refresh={pathChanged}
                        busy={managers.busy || managers.reserved.size > 0}
                    />
                )}
                {page === "managerSections" && <ManagerSettings {...managers} lang={lang} />}
                {page === "updates" && <CheckSettings lang={lang} />}
                {page === "history" && <HistorySettings lang={lang} />}
                {page === "diskAccess" && <DiskAccess lang={lang} enabled={managers.enabled} />}
                {page === "aboutApp" && <About lang={lang} />}
            </section>
        </>
    );
}
