import { invoke } from "@tauri-apps/api/core";
import { Beer, Download, LoaderCircle, RefreshCw } from "lucide-react";
import { Dialog } from "radix-ui";
import * as React from "react";

import { labels } from "@/i18n";
import { publishIssue } from "@/issues";

import {
    type Group,
    groups,
    type Locale,
    type Manager,
    ManagerIcon,
    type ManagerOffer,
    managers,
    type ManagerStatus,
    membersFor,
    providerKey,
    sources,
} from "./managers";
import { StartOllama } from "./start-ollama";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
function InstallOption({
    offer,
    compact,
    install,
    busy,
    lang,
}: Locale & {
    compact: boolean;
    offer: ManagerOffer;
    install: (offer: ManagerOffer) => void;
    busy: boolean;
}) {
    const [open, setOpen] = React.useState(false);
    const confirm = React.useCallback(() => {
        setOpen(false);
        install(offer);
    }, [offer, install]);
    return (
        <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger asChild>
                <Button
                    variant={compact ? "ghost" : "link"}
                    size={compact ? "icon-xs" : "xs"}
                    disabled={busy}
                    title={
                        labels.installWithBrew[lang] +
                        " · " +
                        offer.package +
                        " " +
                        offer.version +
                        " · " +
                        offer.command
                    }
                    aria-label={labels.install[lang] + " " + offer.package}
                >
                    {compact ? (
                        <Download />
                    ) : (
                        <>
                            <Beer aria-hidden="true" />
                            {labels.install[lang]} {offer.package}
                        </>
                    )}
                </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
                <Dialog.Overlay className="veil" />
                <Dialog.Content className="confirmation modal">
                    <Dialog.Title>{labels.installWithBrew[lang]}</Dialog.Title>
                    <Dialog.Description>
                        {managers[offer.manager][0]} · {offer.package} {offer.version}
                    </Dialog.Description>
                    <pre>{offer.command}</pre>
                    <Button disabled={busy} onClick={confirm}>
                        {labels.confirm[lang]}
                    </Button>
                    <Dialog.Close asChild>
                        <Button variant="outline">{labels.cancel[lang]}</Button>
                    </Dialog.Close>
                </Dialog.Content>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

type Versions = Partial<Record<Manager | "python", string>>;
// A completed scan owns its requests. Switching tabs reuses both pending and completed reads.
type ScanData<T> = { key?: string; task: Promise<T>; value?: T };
function scanCache<T>(load: (status: ManagerStatus, key?: string) => Promise<T>) {
    const cache = new WeakMap<ManagerStatus, ScanData<T>>();
    return function useScanData(status: ManagerStatus, scanning: boolean, key?: string) {
        const [data, set] = React.useState(() => {
            const saved = cache.get(status);
            return saved?.key === key ? saved?.value : undefined;
        });
        React.useEffect(() => {
            if (scanning || status.partial) {
                return undefined;
            }
            let active = true;
            let entry = cache.get(status);
            if (!entry || entry.key !== key) {
                entry = { key, task: load(status, key) };
                cache.set(status, entry);
            }
            const current = entry;
            void current.task.then((value) => {
                current.value = value;
                if (active) {
                    set(value);
                }
                return undefined;
            });
            return () => {
                active = false;
            };
        }, [status, scanning, key]);
        return data;
    };
}
const useVersions = scanCache<Versions>(async ({ installed }, python) => {
    if (!installed.length) {
        return {};
    }
    return invoke<Versions>("manager_versions", { installed, python }).catch(() => ({}));
});
const useOffers = scanCache(async (status) => {
    const missing = Object.keys(managers).filter(
        (m) =>
            !status.installed.includes(m as Manager) &&
            !status.invalidPaths?.includes(m as Manager),
    );
    try {
        const offers =
            status.installed.includes("brew") && missing.length
                ? await invoke<ManagerOffer[]>("manager_offers", { missing })
                : [];
        return { status, offers: offers ?? [], error: "" };
    } catch (error) {
        return { status, offers: [], error: String(error) };
    }
});

export function ManagerSettings({
    children,
    reserved,
    writing,
    python,
    install,
    installing,
    status,
    refresh,
    scanning,
    enabled,
    change,
    original,
    busy,
    lang,
}: Locale & {
    children?: React.ReactNode;
    reserved: Set<string>;
    writing: boolean;
    python?: string;
    install: (offer: ManagerOffer) => void;
    installing: string;
    status: ManagerStatus;
    refresh: () => void;
    scanning: boolean;
    enabled: Group[];
    change: (next: Group[]) => void;
    original: boolean;
    busy: boolean;
}) {
    const versions = useVersions(status, scanning, python);
    const result = useOffers(status, scanning);
    React.useEffect(() => {
        if (result) {
            publishIssue(
                "Homebrew · " + labels.managerSections[lang],
                result.error,
                !!result.error,
            );
        }
    }, [result, lang]);
    const offers = result?.offers ?? [];
    const toggle = React.useCallback(
        (event: React.MouseEvent<HTMLButtonElement>) => {
            const group = sources.find((key) => key === event.currentTarget.value);
            if (group) {
                change(sources.filter((key) => enabled.includes(key) !== (key === group)));
            }
        },
        [enabled, change],
    );
    function renderOption(source: Group) {
        const available = membersFor(source, status);
        const absent = !available.length;
        const checked = enabled.includes(source) && !absent;
        const missing = groups[source].filter((m) => !status.installed.includes(m));
        const unavailable = missing.filter((m) => status.invalidPaths?.includes(m));
        const description = unavailable.length
            ? unavailable.map((m) => managers[m][0]).join(", ") +
              " · " +
              labels.localPaths[lang] +
              " · " +
              labels.resetPath[lang]
            : absent
              ? labels.notDetected[lang]
              : source === "ollama"
                ? status.running
                    ? labels.serviceRunning[lang]
                    : labels.serviceStopped[lang]
                : missing.length
                  ? missing.map((m) => managers[m][0]).join(", ") + " · " + labels.notDetected[lang]
                  : labels.installed[lang];
        const name =
            source === "pip"
                ? "Python · pip · pipx"
                : groups[source].map((key) => managers[key][0]).join(" · ");
        return (
            <div key={source} className="manager-option" data-active={checked}>
                <label data-absent={absent} title={name + " · " + description}>
                    <ManagerIcon manager={source} original={original} />
                    <span>
                        <strong>{managers[source][0]}</strong>
                        {source === "pip" && available.includes("pip") && (
                            <span className="component-version block">
                                Python {versions?.python ?? (versions ? "—" : "…")}
                            </span>
                        )}
                        {available.map((key) => (
                            <span
                                key={key}
                                className="component-name"
                                title={
                                    key === "android"
                                        ? "Android SDK Command-line Tools"
                                        : labels.version[lang]
                                }
                            >
                                <span
                                    className={
                                        key === source && key !== "pip" ? "sr-only" : undefined
                                    }
                                >
                                    {managers[key][0]}{" "}
                                </span>
                                <span className="component-version">
                                    {key === "android" ? "CLI " : ""}
                                    {versions?.[key] ?? (versions ? "—" : "…")}
                                </span>
                            </span>
                        ))}
                        <small
                            className={
                                !unavailable.length &&
                                (absent ||
                                    (!missing.length && (source !== "ollama" || !status.running)))
                                    ? "sr-only"
                                    : undefined
                            }
                        >
                            {description}
                        </small>
                    </span>
                    <Checkbox
                        value={source}
                        checked={checked}
                        onClick={toggle}
                        disabled={
                            absent ||
                            writing ||
                            (busy && source === "brew") ||
                            (checked && enabled.length === 1)
                        }
                        aria-label={name}
                    />
                </label>
                {offers
                    .filter(
                        (offer, index) =>
                            missing.includes(offer.manager) &&
                            offers.findIndex(
                                (o) => o.package === offer.package && missing.includes(o.manager),
                            ) === index,
                    )
                    .map((offer) =>
                        installing === offer.package ? (
                            <small
                                key={offer.package}
                                title={labels.installingManager[lang] + " " + offer.package}
                            >
                                {absent ? (
                                    labels.installingManager[lang] + " " + offer.package + "…"
                                ) : (
                                    <LoaderCircle className="animate-spin" size={15} />
                                )}
                            </small>
                        ) : (
                            <InstallOption
                                compact={!absent}
                                key={offer.command + offer.version}
                                offer={offer}
                                install={install}
                                lang={lang}
                                busy={
                                    reserved.has(providerKey(offer)) ||
                                    scanning ||
                                    result?.status !== status
                                }
                            />
                        ),
                    )}
            </div>
        );
    }
    return (
        <>
            <div className="bar manager-options-heading">
                <h2>{labels.managerSections[lang]}</h2>
                <Button
                    variant="ghost"
                    size="icon"
                    title={labels.checkManagers[lang]}
                    aria-busy={scanning}
                    disabled={writing || scanning}
                    onClick={refresh}
                >
                    <RefreshCw className={scanning ? "animate-spin" : undefined} />
                </Button>
            </div>
            <div className="manager-builder">
                <div className="manager-options-grid">
                    {[false, true].map((missingGroup) => {
                        const items = sources.filter(
                            (source) => !membersFor(source, status).length === missingGroup,
                        );
                        if (!items.length) {
                            return null;
                        }
                        return (
                            <div key={String(missingGroup)}>
                                <h3>
                                    {missingGroup
                                        ? labels.notDetected[lang]
                                        : labels.installed[lang]}
                                    <small>
                                        {missingGroup
                                            ? items.length
                                            : items.filter((key) => enabled.includes(key)).length +
                                              " / " +
                                              items.length}
                                    </small>
                                </h3>
                                <div className={missingGroup ? "manager-missing" : "manager-tiles"}>
                                    {items.map(renderOption)}
                                </div>
                                {!missingGroup && items.includes("ollama") && !status.running && (
                                    <div className="service-prompt">
                                        <small>Ollama · {labels.serviceStopped[lang]}</small>
                                        <StartOllama
                                            lang={lang}
                                            ready={refresh}
                                            disabled={scanning}
                                        />
                                    </div>
                                )}
                            </div>
                        );
                    })}
                    <small>
                        {enabled.length ? labels.keepManager[lang] : labels.chooseManager[lang]}
                    </small>
                </div>
                {children}
            </div>
        </>
    );
}
