import {
    Boxes,
    ChevronDown,
    ChevronUp,
    FolderOpen,
    GitBranch,
    GripVertical,
    HardDrive,
    History,
    Info,
    ListTree,
    Palette,
    PanelsTopLeft,
    RefreshCw,
    Shield,
    SlidersHorizontal,
    Tags,
} from "lucide-react";
import * as React from "react";

import { colors, optionalFields, optionalSections, type useAppearance } from "@/appearance";
import { labels, languages } from "@/i18n";

import { About } from "./about";
import { TagSettings } from "./annotations";
import { CheckSettings } from "./check-settings";
import Choice, { Segments } from "./choice";
import { DiskAccess } from "./disk-access";
import { GitHubSettings } from "./github";
import { HistorySettings } from "./history-settings";
import { LocalPaths } from "./local-paths";
import { ManagerSettings } from "./manager-settings";
import {
    ecosystemName,
    ecosystems,
    type Group,
    ManagerIcon,
    managers as providers,
} from "./managers";
import { SecuritySettings } from "./security-settings";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";

const sections = [
    ["managerSections", Boxes, ["checkManagers", "managerOrder"]],
    ["appearance", Palette, ["theme", "accent"]],
    [
        "interface",
        SlidersHorizontal,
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
    ["details", ListTree, optionalFields],
    ["sidebarSections", PanelsTopLeft, optionalSections],
    ["tags", Tags, ["newTag"]],
    ["security", Shield, ["authHint", "quarantine"]],
    ["github", GitBranch, ["githubCli"]],
    ["updates", RefreshCw, ["appCheck", "catalogCheck", "packageCheck", "caskReinstall"]],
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
        (index: number, to: number) => {
            if (!managers.writing && order[index] && order[to] && index !== to) {
                const next = order.slice();
                next.splice(to, 0, ...next.splice(index, 1));
                reorder(next);
            }
        },
        [order, reorder, managers.writing],
    );
    const stepOrder = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const index = Number(e.currentTarget.value);
            move(index, index + Number(e.currentTarget.dataset.step));
        },
        [move],
    );
    const chooseTheme = React.useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => setMode(Number(e.currentTarget.value)),
        [setMode],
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
            <section key={page} data-page={page}>
                {!page && <p>{t("empty")}</p>}
                {page === "appearance" && (
                    <>
                        <h2>{t("appearance")}</h2>
                        <fieldset className="theme-options">
                            <legend>{t("theme")}</legend>
                            {modes.map((name, i) => (
                                <Button
                                    key={name}
                                    variant="outline"
                                    value={i}
                                    onClick={chooseTheme}
                                    aria-pressed={i === mode}
                                >
                                    <span aria-hidden="true" data-mode={i}>
                                        <i />
                                        <i />
                                        <i />
                                    </span>
                                    {name}
                                </Button>
                            ))}
                        </fieldset>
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
                        ).map(([name, value, change, options]) => {
                            const Control =
                                name === "installMode" || name === "motion" ? Choice : Segments;
                            return (
                                <div key={name} className="setting">
                                    <span>{t(name)}</span>
                                    <Control
                                        label={t(name)}
                                        value={value}
                                        change={change}
                                        options={options}
                                    />
                                </div>
                            );
                        })}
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
                        <div className="settings-grid">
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
                        </div>
                    </>
                )}
                {page === "managerSections" && (
                    <>
                        <ManagerSettings {...managers} lang={lang}>
                            <div className="order-panel">
                                <h2>{t("managerOrder")}</h2>
                                {order.map((group, index) => (
                                    <div key={group} className="order-row" data-position={index}>
                                        <OrderGrip
                                            index={index}
                                            move={move}
                                            hint={t("orderHint")}
                                        />
                                        <ManagerIcon manager={group} original={managers.original} />
                                        {ecosystemName(group)}
                                        <div>
                                            {([-1, 1] as const).map((step) => (
                                                <Button
                                                    key={step}
                                                    variant="ghost"
                                                    size="icon-xs"
                                                    title={
                                                        t(step < 0 ? "moveUp" : "moveDown") +
                                                        " · " +
                                                        ecosystemName(group)
                                                    }
                                                    data-step={step}
                                                    onClick={stepOrder}
                                                    value={index}
                                                    disabled={
                                                        managers.writing || !order[index + step]
                                                    }
                                                >
                                                    {step < 0 ? <ChevronUp /> : <ChevronDown />}
                                                </Button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                                <p>{t("orderHint")}</p>
                            </div>
                        </ManagerSettings>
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
                {page === "updates" && <CheckSettings lang={lang} />}
                {page === "history" && <HistorySettings lang={lang} />}
                {page === "diskAccess" && <DiskAccess lang={lang} enabled={managers.enabled} />}
                {page === "aboutApp" && <About lang={lang} />}
            </section>
        </>
    );
}

function OrderGrip({
    index,
    move,
    hint,
}: {
    index: number;
    move: (from: number, to: number) => void;
    hint: string;
}) {
    const capture = React.useCallback((event: React.PointerEvent<HTMLSpanElement>) => {
        if (event.button === 0) {
            event.currentTarget.setPointerCapture(event.pointerId);
        }
    }, []);
    const drop = React.useCallback(
        (event: React.PointerEvent<HTMLSpanElement>) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                return;
            }
            const row = document
                .elementFromPoint(event.clientX, event.clientY)
                ?.closest<HTMLElement>(".order-row");
            if (row) {
                move(index, Number(row.dataset.position));
            }
        },
        [index, move],
    );
    return (
        <span className="order-grip" title={hint} onPointerDown={capture} onPointerUp={drop}>
            <GripVertical size={15} />
        </span>
    );
}
