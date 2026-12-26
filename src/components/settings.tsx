import {
    Boxes,
    Camera,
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
    Tags,
} from "lucide-react";
import * as React from "react";
import { createPortal } from "react-dom";

import {
    colors,
    optionalFields,
    optionalSections,
    sidebarItems,
    type useAppearance,
} from "@/appearance";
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
    groups,
    ManagerIcon,
    managers as providers,
    sidebarKey,
} from "./managers";
import { SecuritySettings } from "./security-settings";
import { settingHints } from "./setting-hints";
import { SettingToggle } from "./setting-toggle";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { EmptyState } from "./ui/selection";

const Remote = React.lazy(() => import("./remote"));
const PackageLibrary = React.lazy(() => import("./package-library"));
type LibraryProps = React.ComponentProps<typeof PackageLibrary>;
const sections = [
    ["managerSections", Boxes, ["checkManagers", "managerOrder"]],
    [
        "appearance",
        Palette,
        [
            "theme",
            "accent",
            "interface",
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
    ["github", GitBranch, ["githubCli", "ghLogin"]],
    ["updates", RefreshCw, ["appCheck", "catalogCheck", "packageCheck", "caskReinstall"]],
    ["remote", HardDrive, ["sshHint"]],
    ["snapshots", Camera, ["autoSnapshot", "newSnapshot"]],
    ["collections", Boxes, ["newCollection", "addItem"]],
    ["history", History, ["historyLimit", "historyDays", "autoSnapshot"]],
    ["localPaths", FolderOpen, ["appFolder"]],
    ["diskAccess", HardDrive, ["diskAuto", "requestDisk", "diskPrivacy", "filesFolders"]],
    ["aboutApp", Info, ["feedback", "version"]],
] as const;
type Page = (typeof sections)[number][0];
type Props = Omit<React.ComponentProps<typeof ManagerSettings>, "lang"> & {
    chooseVersion: LibraryProps["chooseVersion"];
    libraryIds: LibraryProps["ids"];
    installed: LibraryProps["installed"];
    submit: LibraryProps["submit"];
    refreshRestored: LibraryProps["refresh"];
    pathChanged: React.ComponentProps<typeof LocalPaths>["refresh"];
    changeSection: React.MouseEventHandler<HTMLButtonElement>;
    reorder: (groups: Group[]) => void;
    appearance: ReturnType<typeof useAppearance>;
};
export default function Settings({
    libraryIds,
    chooseVersion,
    installed,
    submit,
    refreshRestored,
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
    const clearSearch = React.useCallback(() => search(""), []);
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
                <React.Suspense fallback={t("loading")}>
                    {page === "remote" && <Remote lang={lang} submit={submit} />}
                    {(page === "snapshots" || page === "collections") && (
                        <PackageLibrary
                            kind={page === "snapshots" ? "snapshot" : "collection"}
                            lang={lang}
                            chooseVersion={chooseVersion}
                            ids={libraryIds}
                            installed={installed}
                            python={managers.python}
                            submit={submit}
                            refresh={refreshRestored}
                            busy={managers.busy}
                        />
                    )}
                </React.Suspense>
                {!page && (
                    <EmptyState reset={clearSearch} label={t("clearSearch")}>
                        {t("empty")}
                    </EmptyState>
                )}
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
                        <h3 className="settings-subtitle">{t("interface")}</h3>
                        {(
                            [
                                [
                                    "managerIcons",
                                    managerIcons,
                                    setManagerIcons,
                                    [t("originalLogos"), "OctoDeck"],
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
                        {(page === "details" ? [null] : managers.enabled).map((group) => (
                            <div key={group ?? "fields"}>
                                {group && (
                                    <h3 className="settings-subtitle">
                                        <ManagerIcon manager={group} original={managers.original} />
                                        {groups[group].map((m) => providers[m][0]).join(" · ")}
                                    </h3>
                                )}
                                <div className="settings-grid">
                                    {(group ? sidebarItems(group) : optionalFields).map((key) => {
                                        const value = group ? sidebarKey(group, key) : key;
                                        return (
                                            <SettingToggle
                                                key={key}
                                                label={t(key)}
                                                hint={settingHints[key][lang]}
                                                group={group ? providers[group][0] : undefined}
                                                checked={!appearance.hidden.includes(value)}
                                                value={value}
                                                onClick={changeSection}
                                            />
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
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
                                            hint={settingHints.orderHint[lang]}
                                            disabled={managers.writing}
                                        >
                                            <ManagerIcon
                                                manager={group}
                                                original={managers.original}
                                            />
                                            {ecosystemName(group)}
                                        </OrderGrip>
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
                                <p>{settingHints.orderHint[lang]}</p>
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
    disabled,
    children,
}: React.PropsWithChildren<{
    index: number;
    move: (from: number, to: number) => void;
    hint: string;
    disabled: boolean;
}>) {
    const [drag, lift] = React.useState<{
        handle: HTMLSpanElement;
        pointerId: number;
        clientX: number;
        clientY: number;
    }>();
    const preview = React.useRef<HTMLDivElement>(null);
    const capture = React.useCallback(
        (event: React.PointerEvent<HTMLSpanElement>) => {
            if (disabled || event.button !== 0 || !event.isPrimary || drag) {
                return;
            }
            event.preventDefault();
            const { currentTarget: handle, pointerId, clientX, clientY } = event;
            handle.setPointerCapture(pointerId);
            lift({ handle, pointerId, clientX, clientY });
        },
        [disabled, drag],
    );
    React.useLayoutEffect(() => {
        if (!drag) {
            return undefined;
        }
        const { handle, pointerId, clientX, clientY } = drag;
        const source = handle.closest<HTMLElement>(".order-row")!;
        const panel = source.parentElement!;
        const rect = source.getBoundingClientRect();
        const card = preview.current!;
        const rows = panel.querySelectorAll<HTMLElement>(".order-row");
        const first = rows[0],
            last = rows[rows.length - 1];
        const offset = clientY - rect.top;
        card.style.height = rect.height - 8 + "px";
        const controller = new AbortController();
        const options = { signal: controller.signal };
        let target: HTMLElement | null = null;
        function position(x: number, y: number) {
            const viewport = panel.getBoundingClientRect();
            const top = Math.max(first.getBoundingClientRect().top, viewport.top + panel.clientTop);
            const bottom = Math.min(
                last.getBoundingClientRect().bottom,
                viewport.bottom - panel.clientTop,
            );
            const clamped = Math.max(top, Math.min(y - offset, bottom - rect.height));
            card.style.transform = `translateY(${clamped - viewport.top - panel.clientTop + panel.scrollTop + 4}px)`;
            const row = document.elementFromPoint(x, y)?.closest<HTMLElement>(".order-row");
            if (!row || row.parentElement !== panel || row === source) {
                target?.removeAttribute("data-insert");
                target = null;
                return undefined;
            }
            const at = Number(row.dataset.position);
            const bounds = row.getBoundingClientRect();
            const delta = y - bounds.top - bounds.height / 2;
            const before = Math.abs(delta) < 2 ? at < index : delta < 0;
            const to = at + Number(!before) - Number(at > index);
            if (target !== row || to === index) {
                target?.removeAttribute("data-insert");
            }
            target = to === index ? null : row;
            if (target) {
                target.dataset.insert = before ? "before" : "after";
            }
            return to;
        }
        function cancel() {
            lift(undefined);
        }
        function track(e: PointerEvent) {
            if (e.pointerId !== pointerId) {
                return;
            }
            const to = position(e.clientX, e.clientY);
            if (e.type === "pointerup") {
                cancel();
                if (to !== undefined) {
                    move(index, to);
                }
            }
        }
        position(clientX, clientY);
        handle.addEventListener("pointermove", track, options);
        handle.addEventListener("pointerup", track, options);
        handle.addEventListener("lostpointercapture", cancel, options);
        handle.addEventListener("pointercancel", cancel, options);
        window.addEventListener("blur", cancel, options);
        window.addEventListener("resize", cancel, options);
        window.addEventListener(
            "keydown",
            (e) => {
                if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    cancel();
                }
            },
            { ...options, capture: true },
        );
        return () => {
            controller.abort();
            target?.removeAttribute("data-insert");
            if (handle.hasPointerCapture(pointerId)) {
                handle.releasePointerCapture(pointerId);
            }
        };
    }, [drag, index, move]);
    const content = (
        <>
            <GripVertical size={15} />
            {children}
        </>
    );
    return (
        <>
            <span className="order-grip" title={hint} data-lifted={!!drag} onPointerDown={capture}>
                {content}
            </span>
            {drag &&
                createPortal(
                    <div ref={preview} aria-hidden="true" className="order-preview">
                        {content}
                    </div>,
                    drag.handle.closest<HTMLElement>(".order-panel")!,
                )}
        </>
    );
}
