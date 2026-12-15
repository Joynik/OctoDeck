import { invoke } from "@tauri-apps/api/core";
import {
    BrushCleaning,
    Check,
    ChevronRight,
    CircleCheck,
    CircleX,
    Clock3,
    Download,
    Eye,
    FileText,
    FolderOpen,
    GitFork,
    History,
    KeyRound,
    KeySquare,
    PackageMinus,
    Play,
    Plus,
    PlusCircle,
    RefreshCw,
    RotateCcw,
    RotateCw,
    Server,
    Settings2,
    ShieldCheck,
    ShieldOff,
    Square,
    StepForward,
    Stethoscope,
    Terminal,
    Trash2,
    Upload,
} from "lucide-react";
import { Dialog } from "radix-ui";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { parseServices, parseTaps } from "@/brew-data";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { labels, message } from "@/i18n";
import { useIssue } from "@/issues";
import type { Package } from "@/main";
import { tapPackages } from "@/tap-packages";

import { RowIcon } from "./media";
import { Side, type SideProps } from "./side";

export const tools = [
    "taps",
    "services",
    "adopt",
    "bundle",
    "clean",
    "diagnostics",
    "history",
] as const;
type Page = (typeof tools)[number];
type Key = keyof typeof labels;
function isLabel(value: string): value is Key {
    return Object.hasOwn(labels, value);
}
export type Tap = {
    formulaNames?: string[] | null;
    caskNames?: string[] | null;
    name: string;
    trusted?: boolean | null;
    official: boolean;
    formulae: number;
    casks: number;
};
type Service = { name: string; status: string; file?: string; user?: string; exit_code?: number };
type RecordEntry = {
    id: number;
    time: number;
    command: string;
    state: "done" | "failed" | "running" | "interrupted";
};
type Activity = [RecordEntry[], string | null, string[], [number, number] | null];
type Plan = { command: string; input: string; preview: string };
type Props = SideProps & {
    inspect: (id: string) => void;
    selected: string;

    page: Page;
    lang: number;
    busy: boolean;
    setBusy: (v: "updating" | null) => void;
    taps: Tap[] | null;
    setTaps: (rows: Tap[] | null) => void;
    applyTrust: (result: string) => string;
    refresh: (catalog: boolean) => Promise<void>;
    packages: Package[];
};
const request = (
    tool: string,
    input = "",
    confirmed: string | null = null,
    trace: string | null = null,
) => invoke<string>("tool", { tool, input, confirmed, trace });
export const hasConsole = (page: string) => ["bundle", "clean", "diagnostics"].includes(page);

function ToolConsole({
    trace,
    running,
    label,
}: {
    trace: string;
    running: boolean;
    label: string;
}) {
    const [lines, show] = useState<string[]>([]);
    const offset = React.useRef(0);
    const view = React.useRef<HTMLPreElement>(null);
    useEffect(() => {
        let active = true;
        let timer: ReturnType<typeof setTimeout>;
        const poll = async () => {
            const data = await invoke<string[]>("tool_output", {
                id: trace,
                offset: offset.current,
            }).catch(() => null);
            if (!active) {
                return;
            }
            if (data?.length) {
                offset.current += data.length;
                show((prev) => prev.concat(data));
            }
            if (running) {
                timer = setTimeout(poll, 200);
            }
        };
        void poll();
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [trace, running]);
    useEffect(() => {
        const el = view.current;
        if (el && lines.length) {
            el.scrollTop = el.scrollHeight;
        }
    }, [lines]);
    if (!running && !lines.length) {
        return null;
    }
    return (
        <pre className="tool-console" aria-label={label}>
            {lines.length ? lines.join("\n") : "…"}
        </pre>
    );
}
const previews = new Set([
    "trust",
    "untrust",
    "cleanup",
    "prune",
    "autoremove",
    "untap",
    "import",
    "adopt",
]);
const readOnly = new Set(["doctor", "config", "export"]);
const commands: Record<string, string> = {
    cleanup: "brew cleanup",
    prune: "brew cleanup --prune=all",
    autoremove: "brew autoremove",
    doctor: "brew doctor",
    config: "brew config",
    update: "brew update",
};
export function Console({ lang, busy }: { lang: number; busy: boolean }) {
    const [activity, update] = useState<Activity>();
    useEffect(() => {
        if (!busy) {
            return undefined;
        }
        let mounted = true;
        const poll = () =>
            invoke<Activity>("activity")
                .then((data) => mounted && update(data))
                .catch(() => false);
        void poll();
        const timer = setInterval(poll, 500);
        return () => {
            mounted = false;
            clearInterval(timer);
        };
    }, [busy]);
    if (!busy || !activity || (!activity[1] && !activity[3])) {
        return null;
    }
    return (
        <div className="console">
            <output>
                {activity[3] && (
                    <b>
                        {activity[3][0]} / {activity[3][1]} ·{" "}
                    </b>
                )}
                {activity[1] ?? labels.loading[lang]}
            </output>
            <details>
                <summary>{labels.console[lang]}</summary>
                <pre>{activity[2].slice(-30).join("\n")}</pre>
            </details>
        </div>
    );
}
function Action({
    command,
    input = "",
    disabled = false,
    run,
    label,
}: {
    command: string;
    input?: string;
    disabled?: boolean;
    run: (cmd: string, arg: string) => void;
    label: string;
}) {
    const icons: Partial<Record<string, typeof Play>> = {
        export: Download,
        import: Upload,
        cleanup: Eye,
        prune: Eye,
        autoremove: Eye,
        doctor: Play,
        config: Play,
        update: RefreshCw,
        adopt: Eye,
        start: Play,
        stop: Square,
        restart: RotateCw,
        run: StepForward,
        untap: Trash2,
        tap: Plus,
        trust: KeyRound,
        untrust: KeySquare,
    };
    const Icon = icons[command];
    const onClick = useCallback(() => run(command, input), [command, input, run]);
    return (
        <Button
            variant={Icon ? "ghost" : "outline"}
            size={Icon ? "icon" : "sm"}
            className={Icon ? "action " + command : ""}
            aria-label={label}
            title={commands[command] ? label + " · " + commands[command] : label}
            disabled={disabled}
            onClick={onClick}
        >
            {Icon ? <Icon /> : label}
        </Button>
    );
}
function candidates(packages: Package[], apps: string[]) {
    const owned = new Set(packages.filter((p) => p.current && p.path).map((p) => p.path));
    const options = new Map<string, Package[]>();
    for (const p of packages) {
        if (!p.cask || p.current || !p.path) {
            continue;
        }
        const filename = p.path.split("/").at(-1) ?? "";
        options.set(filename, [...(options.get(filename) ?? []), p]);
    }
    return apps
        .filter((path) => !owned.has(path))
        .flatMap((path) =>
            (options.get(path.split("/").at(-1) ?? "") ?? []).map((p) => ({ path, p })),
        );
}
function TapContents({
    tap,
    packages,
    lang,
    select,
    selected,
    only,
    locked,
}: {
    tap: Tap;
    packages: Package[];
    lang: number;
    select: React.MouseEventHandler<HTMLButtonElement>;
    selected: string;
    only: boolean;
    locked: boolean;
}) {
    const list = React.useMemo(() => {
        const members = packages.filter((p) => p.tap === tap.name);
        return [false, true]
            .flatMap((cask) =>
                tapPackages(
                    (cask ? tap.caskNames : tap.formulaNames) ?? [],
                    members.filter((p) => p.cask === cask),
                    only,
                ).map(({ name, item, variants, installed }) => ({
                    name,
                    item,
                    variants,
                    installed,
                    cask,
                })),
            )
            .toSorted((a, b) => a.name.localeCompare(b.name));
    }, [packages, tap, only]);
    const [limit, more] = useState(60);
    const next = useCallback(() => more((v) => v + 60), []);
    return (
        <div className="tap-details">
            {list.slice(0, limit).map(({ name, cask, item, variants, installed }) => {
                const id = String(cask) + ":" + (item?.id ?? tap.name + "/" + name);
                return (
                    <Button
                        key={id}
                        value={id}
                        onClick={select}
                        variant="ghost"
                        disabled={locked}
                        className="data-row"
                        aria-pressed={id === selected}
                    >
                        {item ? (
                            <RowIcon item={item} />
                        ) : (
                            <span className="symbol">
                                <GitFork />
                            </span>
                        )}
                        <span className="row-copy">
                            <span>
                                <b>{item?.name.split("/").at(-1) ?? name}</b>{" "}
                                <span className={cask ? "tag cask" : "tag"}>
                                    {cask ? "Cask" : "Formula"}
                                </span>
                            </span>
                            <small>
                                {item?.description || item?.id || tap.name + "/" + name}
                                {variants > 1 && " · " + labels.variants[lang] + " " + variants}
                            </small>
                            {installed.some((v) => v !== name) && (
                                <small>
                                    {labels.installed[lang]} · {installed.join(", ")}
                                </small>
                            )}
                        </span>
                        {item?.current && (
                            <>
                                <small>{item.current}</small>
                                <Check className="good" />
                            </>
                        )}
                        <ChevronRight />
                    </Button>
                );
            })}
            {!list.length && <p>{labels.empty[lang]}</p>}
            {list.length > limit && (
                <Button variant="outline" onClick={next}>
                    {labels.next[lang]} · {list.length - limit}
                </Button>
            )}
        </div>
    );
}

export function Operations({
    page,
    lang,
    busy,
    setBusy,
    refresh,
    taps,
    setTaps,
    applyTrust,
    packages,
    side,
    drag,
    reveal,
    inspect,
    selected,
}: Props) {
    const t = (k: Key) => labels[k][lang];
    const [text, setText] = useState("");
    const [file, setFile] = useState("");
    const [fileName, setFileName] = useState("");
    const fileInput = React.useRef<HTMLInputElement>(null);
    const browseFile = useCallback(() => fileInput.current?.click(), []);
    const fileRead = React.useRef(0);
    const [expanded, expand] = useState("");
    const [only, filter] = useState(false);
    const [focus, focusOn] = useState("");
    const [manual, dialog] = useState(false);
    const [missing, missingSet] = useState("");
    const selectMember = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const id = e.currentTarget.value;
            missingSet(id);
            inspect(id);
        },
        [inspect],
    );
    const toggleTap = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const value = e.currentTarget.value;
            const installed = e.currentTarget.dataset.only === "true";
            expand(value === expanded && only === installed ? "" : value);
            filter(installed);
            inspect("");
            missingSet("");
        },
        [expanded, only, inspect],
    );
    const pick = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            focusOn(e.currentTarget.value);
            reveal();
        },
        [reveal],
    );

    const [services, setServices] = useState<Service[]>([]);
    const [manualPath, setManualPath] = useState("");
    const changePath = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => setManualPath(e.target.value),
        [],
    );
    const [apps, setApps] = useState<string[]>([]);
    const [history, setHistory] = useState<RecordEntry[]>([]);
    const [loading, setLoading] = useState(false);
    const [trace, setTrace] = useState("");
    const [running, setRunning] = useState(false);
    const [output, setOutput] = useState("");
    const [error, setError] = useState("");
    useIssue("Homebrew · " + labels[page][lang], message(error, lang));
    const [plan, setPlan] = useState<Plan>();
    const [checking, setChecking] = useState(false);
    const sequence = React.useRef(0);
    const queue = React.useRef(Promise.resolve());
    const [epoch, setEpoch] = useState(0);
    const reload = useCallback(() => setEpoch((v) => v + 1), []);
    const cancel = useCallback(() => {
        setPlan(undefined);
        setTrace("");
    }, []);
    const input = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => setText(e.target.value),
        [],
    );
    const readFile = useCallback(
        async (e: React.ChangeEvent<HTMLInputElement>) => {
            const f = e.target.files?.[0];
            if (!f) {
                return;
            }
            e.target.value = "";
            const seq = ++fileRead.current;
            setFileName(f.name);
            setFile("");
            setTrace("");
            setOutput("");
            setError("");
            cancel();
            if (f.size > 1048576) {
                setError("Brewfile > 1 MiB");
                return;
            }
            try {
                const contents = await f.text();
                if (seq === fileRead.current) {
                    setFile(contents);
                }
            } catch (err) {
                if (seq === fileRead.current) {
                    setError(String(err));
                }
            }
        },
        [cancel],
    );
    const readEpoch = React.useRef(-1);
    useEffect(() => {
        if (
            busy ||
            hasConsole(page) ||
            (page === "taps" ? taps !== null : readEpoch.current === epoch)
        ) {
            return undefined;
        }
        let active = true;
        async function read() {
            if (page === "services") {
                const rows: Service[] = parseServices(await request("services"));
                if (active) {
                    setServices(rows);
                }
            }
            if (page === "taps") {
                const list = await request("taps");
                if (active) {
                    setLoading(false);
                    setTaps(parseTaps(list));
                }
            }
            if (page === "adopt") {
                const paths = await invoke<string[]>("applications");
                if (active) {
                    setApps(paths);
                }
            }
            if (page === "history") {
                const [entries] = await invoke<Activity>("activity");
                if (active) {
                    setHistory(entries);
                }
            }
        }
        const timer = setTimeout(
            () => {
                setLoading(true);
                void read()
                    .then(() => {
                        if (active) {
                            readEpoch.current = epoch;
                        }
                        return undefined;
                    })
                    .catch((err) => active && setError(String(err)))
                    .finally(() => {
                        if (active) {
                            setLoading(false);
                        }
                    });
            },
            epoch === 0 ? 0 : 50,
        );
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [page, epoch, busy, taps, setTaps]);
    const perform = useCallback(
        async (command: string, arg: string, confirmed: string | null = null) => {
            if (busy || loading) {
                return;
            }
            reveal();
            if (page === "taps") {
                inspect("");
                missingSet("");
            }
            if (command === "adopt") {
                dialog(false);
            }
            focusOn(arg || command);
            const trust = command === "trust" || command === "untrust";
            const isPreview = previews.has(command) && confirmed === null;
            setBusy("updating");
            cancel();
            setError("");
            setOutput("");
            try {
                const id = hasConsole(page) ? crypto.randomUUID() : null;
                setTrace(id ?? "");
                setRunning(!!id);
                const result = await request(command, arg, confirmed, id);
                if (trust && confirmed !== null) {
                    setOutput(applyTrust(result));
                } else if (isPreview && result) {
                    setPlan({ command, input: arg, preview: result });
                } else {
                    const streamed =
                        id && !isPreview && command !== "export" && command !== "import";
                    setOutput(
                        streamed
                            ? labels.done[lang]
                            : result || (isPreview ? labels.nothing[lang] : labels.done[lang]),
                    );
                }
                if (command === "tap") {
                    setText("");
                }
            } catch (err) {
                setError(String(err) || labels.error[lang]);
            }
            setRunning(false);
            if (
                !isPreview &&
                !readOnly.has(command) &&
                !trust &&
                page !== "services" &&
                command !== "cleanup" &&
                command !== "prune"
            ) {
                await refresh(page === "adopt" || page === "taps");
                if (page === "adopt") {
                    reload();
                }
            } else {
                if (page === "services") {
                    reload();
                }
                setBusy(null);
            }
        },
        [busy, loading, setBusy, cancel, lang, refresh, page, reload, reveal, inspect, applyTrust],
    );
    const confirm = useCallback(() => {
        if (plan) {
            void perform(plan.command, plan.input, plan.preview);
        }
    }, [perform, plan]);
    const adoptRow = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const arg = e.currentTarget.value;
            const token = ++sequence.current;
            reveal();
            dialog(false);
            focusOn(arg);
            cancel();
            setError("");
            setOutput("");
            setChecking(true);
            queue.current = queue.current.then(async () => {
                if (token !== sequence.current) {
                    return undefined;
                }
                try {
                    const preview = await request("adopt", arg);
                    if (token === sequence.current) {
                        setPlan({ command: "adopt", input: arg, preview });
                    }
                } catch (err) {
                    if (token === sequence.current) {
                        setError(String(err));
                    }
                } finally {
                    if (token === sequence.current) {
                        setChecking(false);
                    }
                }
                return undefined;
            });
        },
        [cancel, reveal],
    );
    const refreshRows = useCallback(() => {
        sequence.current += 1;
        setChecking(false);
        cancel();
        focusOn("");
        setOutput("");
        setError("");
        if (page === "taps") {
            setTaps(null);
        }
        reload();
    }, [cancel, reload, page, setTaps]);
    const matches = React.useMemo(
        () => (page === "adopt" ? candidates(packages, apps) : []),
        [page, packages, apps],
    );
    const installedByTap = React.useMemo(() => {
        const counts = new Map<string, number>();
        if (page === "taps") {
            for (const p of packages) {
                if (p.current) {
                    counts.set(p.tap, (counts.get(p.tap) ?? 0) + 1);
                }
            }
        }
        return counts;
    }, [page, packages]);
    const locked = busy || loading || (!!plan && page !== "adopt");
    const statuses: Record<string, Key> = {
        started: "started",
        stopped: "stopped",
        none: "inactive",
        error: "failed",
        unknown: "unknown",
    };
    const service = services.find((s) => s.name === focus) ?? services[0];
    const formula = packages.find(
        (p) => !p.cask && p.current && p.id.split("/").at(-1) === service?.name,
    );
    const entry = history.find((h) => String(h.id) === focus) ?? history[0];
    const tap = taps?.find((x) => x.name === expanded);
    const match = matches.find((x) => JSON.stringify([x.p.id, x.path]) === focus);
    const selectedAdopt = match ?? (!focus ? matches[0] : undefined);
    const feedback = (
        <>
            {" "}
            {trace && (!plan || page !== "clean") && (
                <ToolConsole key={trace} trace={trace} running={running} label={t("console")} />
            )}
            {checking && <output>{t("checking")}</output>}
            {output && <pre className="result">{output}</pre>}
            {plan && (
                <div className="plan">
                    <h2>{t("preview")}</h2>
                    <code>
                        {commands[plan.command] ??
                            (isLabel(plan.command) ? t(plan.command) : plan.command)}
                        {page === "clean" ? " --dry-run" : ""}
                    </code>
                    {plan.command === "trust" && <p>{t("trustHint")}</p>}
                    <pre className={page === "clean" ? "tool-console" : undefined}>
                        {plan.preview}
                    </pre>
                    <div className="batch">
                        <Button disabled={busy} onClick={confirm}>
                            {t("confirm")}
                        </Button>
                        <Button variant="outline" onClick={cancel}>
                            {t("cancel")}
                        </Button>
                    </div>
                </div>
            )}
        </>
    );
    const hint =
        page === "bundle"
            ? "bundleHint"
            : page === "clean"
              ? "cleanHint"
              : page === "diagnostics"
                ? "diagnosticsHint"
                : page === "history"
                  ? "historyHint"
                  : page === "services"
                    ? "servicesHint"
                    : page === "adopt"
                      ? "adoptHint"
                      : null;
    const toolIcons = {
        config: Settings2,
        doctor: Stethoscope,
        update: RotateCcw,
        cleanup: BrushCleaning,
        prune: FolderOpen,
        autoremove: PackageMinus,
    };
    return (
        <>
            <section className="operations">
                <div className="bar">
                    <h1>{t(page)}</h1>
                    {page === "adopt" && (
                        <Dialog.Root open={manual} onOpenChange={dialog}>
                            <Dialog.Trigger asChild>
                                <Button variant="outline" disabled={locked}>
                                    <PlusCircle />
                                    {t("manual")}
                                </Button>
                            </Dialog.Trigger>
                            <Dialog.Portal>
                                <Dialog.Overlay className="veil" />
                                <Dialog.Content className="confirmation modal">
                                    <Dialog.Title>{t("manual")}</Dialog.Title>
                                    <Dialog.Description>{t("manualHint")}</Dialog.Description>
                                    <Input
                                        value={manualPath}
                                        onChange={changePath}
                                        aria-label={t("appPath")}
                                        placeholder="/Applications/Firefox.app"
                                    />
                                    <Input
                                        value={text}
                                        onChange={input}
                                        aria-label="Cask"
                                        placeholder="firefox"
                                    />
                                    <Button
                                        value={JSON.stringify([text.trim(), manualPath.trim()])}
                                        onClick={adoptRow}
                                        disabled={
                                            locked ||
                                            !apps.includes(manualPath.trim()) ||
                                            !text.trim()
                                        }
                                    >
                                        <Eye />
                                        {t("preview")}
                                    </Button>
                                    <Dialog.Close asChild>
                                        <Button variant="outline">{t("cancel")}</Button>
                                    </Dialog.Close>
                                </Dialog.Content>
                            </Dialog.Portal>
                        </Dialog.Root>
                    )}
                    {["services", "taps", "adopt", "history"].includes(page) && (
                        <Button
                            variant="ghost"
                            size="icon"
                            title={t("refresh")}
                            aria-label={t("refresh")}
                            disabled={locked}
                            onClick={refreshRows}
                        >
                            <RefreshCw />
                        </Button>
                    )}
                </div>
                {(busy || loading) && <output>{t(loading ? "loading" : "updating")}</output>}
                {!side && feedback}
                {page === "taps" && (
                    <>
                        <div className="batch">
                            <Input
                                placeholder="owner/repo"
                                aria-label={t("tap")}
                                value={text}
                                onChange={input}
                                disabled={locked}
                            />
                            <Action
                                command="tap"
                                input={text.trim()}
                                label={t("tap")}
                                run={perform}
                                disabled={locked || !text.trim()}
                            />
                        </div>
                        {taps?.map((r) => {
                            const { name, trusted, official, formulae, casks } = r;
                            const count = installedByTap.get(name) ?? 0;
                            const Trust = official || trusted ? ShieldCheck : ShieldOff;
                            return (
                                <div className="tap-entry" key={name}>
                                    <div className="tap-head">
                                        <Button
                                            className="tap-toggle"
                                            variant="ghost"
                                            value={name}
                                            onClick={toggleTap}
                                            aria-expanded={expanded === name}
                                            disabled={locked}
                                        >
                                            <ChevronRight />
                                            <span className="row-copy">
                                                <span>
                                                    <b>{name}</b>
                                                    <span
                                                        className={
                                                            official || trusted
                                                                ? "trust-tag good"
                                                                : "trust-tag caution"
                                                        }
                                                    >
                                                        <Trust />
                                                        {t(
                                                            official
                                                                ? "official"
                                                                : trusted
                                                                  ? "trusted"
                                                                  : trusted === false
                                                                    ? "untrusted"
                                                                    : "unknown",
                                                        )}
                                                    </span>
                                                </span>
                                                <small>
                                                    Formula · {formulae}　 Cask · {casks}
                                                </small>
                                            </span>
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            value={name}
                                            data-only="true"
                                            onClick={toggleTap}
                                            disabled={locked}
                                            aria-pressed={expanded === name && only}
                                        >
                                            {count} · {t("installed")}
                                        </Button>
                                        {!official && typeof trusted === "boolean" && (
                                            <Action
                                                command={trusted ? "untrust" : "trust"}
                                                label={t(trusted ? "untrust" : "trust")}
                                                input={name}
                                                run={perform}
                                                disabled={locked}
                                            />
                                        )}
                                        <Action
                                            command="untap"
                                            input={name}
                                            label={t("untap")}
                                            run={perform}
                                            disabled={locked}
                                        />
                                    </div>
                                    {expanded === name && (
                                        <TapContents
                                            tap={r}
                                            packages={packages}
                                            lang={lang}
                                            only={only}
                                            select={selectMember}
                                            selected={selected}
                                            locked={locked}
                                        />
                                    )}
                                </div>
                            );
                        })}
                    </>
                )}
                {page === "services" && (
                    <>
                        {services.map((s) => (
                            <div key={s.name} className="service-row">
                                <Button
                                    variant="ghost"
                                    className="data-row"
                                    value={s.name}
                                    onClick={pick}
                                    aria-pressed={s === service}
                                >
                                    <Server />
                                    <span className="row-copy">
                                        <b>{s.name}</b>
                                        <small>{s.user}</small>
                                    </span>
                                    <span
                                        className={
                                            s.status === "started"
                                                ? "good"
                                                : s.status === "error"
                                                  ? "danger"
                                                  : "muted"
                                        }
                                    >
                                        ● {t(statuses[s.status] ?? "unknown")}
                                    </span>
                                </Button>
                                <div className="service-actions">
                                    {(s.status === "started"
                                        ? (["stop", "restart"] as const)
                                        : (["start", "run", "stop"] as const)
                                    ).map((cmd) => (
                                        <Action
                                            key={cmd}
                                            command={cmd}
                                            label={t(cmd)}
                                            input={s.name}
                                            run={perform}
                                            disabled={locked}
                                        />
                                    ))}
                                </div>
                            </div>
                        ))}
                        {!loading && !services.length && <p>{t("empty")}</p>}
                    </>
                )}
                {page === "adopt" && (
                    <>
                        {matches.map(({ path, p }) => (
                            <Button
                                className="data-row"
                                key={path + p.id}
                                value={JSON.stringify([p.id, path])}
                                variant="ghost"
                                disabled={locked}
                                onClick={adoptRow}
                                aria-pressed={
                                    selectedAdopt?.path === path && selectedAdopt.p.id === p.id
                                }
                                title={t("preview")}
                            >
                                <RowIcon item={p} />
                                <span className="row-copy">
                                    <b>{p.name}</b>
                                    <small>{path}</small>
                                </span>
                                <small>{p.id}</small>
                                <Eye />
                            </Button>
                        ))}
                        {!matches.length && !busy && <p>{t("empty")}</p>}
                    </>
                )}
                {page === "bundle" && (
                    <>
                        <div className="utility">
                            <FileText />
                            <span>
                                <b>{t("export")}</b>
                                <small>~/Downloads/Brewfile</small>
                            </span>
                            <Action
                                command="export"
                                label={t("export")}
                                run={perform}
                                disabled={locked}
                            />
                        </div>
                        <div className="utility file-import">
                            <FolderOpen />
                            <span>
                                <b>{t("import")}</b>
                                <Button
                                    className="file-picker"
                                    variant="outline"
                                    disabled={locked}
                                    onClick={browseFile}
                                    title={fileName || t("noFile")}
                                >
                                    <span>{t("chooseFile")}</span>
                                    <small>{fileName || t("noFile")}</small>
                                </Button>
                                <Input
                                    ref={fileInput}
                                    hidden
                                    type="file"
                                    aria-label={t("import")}
                                    onChange={readFile}
                                    disabled={locked}
                                />
                            </span>
                            <Action
                                command="import"
                                input={file}
                                label={t("import") + " · " + t("preview")}
                                run={perform}
                                disabled={!file || locked}
                            />
                        </div>
                    </>
                )}
                {(page === "clean" || page === "diagnostics") &&
                    (page === "clean"
                        ? (["cleanup", "prune", "autoremove"] as const)
                        : (["config", "doctor", "update"] as const)
                    ).map((cmd) => {
                        const Icon = toolIcons[cmd];
                        return (
                            <div className="utility" key={cmd} data-active={focus === cmd}>
                                <Icon />
                                <span>
                                    <b>{t(cmd)}</b>
                                    <small>{commands[cmd]}</small>
                                </span>
                                <Action
                                    command={cmd}
                                    label={t(page === "clean" ? "preview" : "execute")}
                                    run={perform}
                                    disabled={locked}
                                />
                            </div>
                        );
                    })}
                {page === "history" && (
                    <>
                        {!loading && !history.length && (
                            <div className="no-history">
                                <History />
                                <h3>{t("emptyHistory")}</h3>
                                {!side && <p>{t("historyHint")}</p>}
                            </div>
                        )}
                        {history.map((h) => {
                            const Icon =
                                h.state === "done"
                                    ? CircleCheck
                                    : h.state === "failed"
                                      ? CircleX
                                      : Clock3;
                            return (
                                <Button
                                    key={h.id}
                                    variant="ghost"
                                    className="data-row"
                                    onClick={pick}
                                    value={h.id}
                                    aria-pressed={entry === h}
                                >
                                    <Icon
                                        className={
                                            h.state === "done"
                                                ? "good"
                                                : h.state === "failed"
                                                  ? "danger"
                                                  : "caution"
                                        }
                                    />
                                    <span className="row-copy">
                                        <b>{h.command}</b>
                                        <small>
                                            {new Date(h.time).toLocaleString(
                                                ["en", "ru", "uk"][lang],
                                            )}
                                        </small>
                                    </span>
                                    {t(h.state)}
                                    <ChevronRight />
                                </Button>
                            );
                        })}
                    </>
                )}
            </section>
            {side && (
                <Side label={t("details")} drag={drag}>
                    <div className="tool-info" key={focus}>
                        {page === "taps" && (
                            <>
                                <h2>
                                    <GitFork />
                                    {tap?.name ?? t("taps")}
                                </h2>
                                {tap && (
                                    <dl>
                                        <dt>Formula</dt>
                                        <dd>{tap.formulae}</dd>
                                        <dt>Cask</dt>
                                        <dd>{tap.casks}</dd>
                                        <dt>{t("installed")}</dt>
                                        <dd>{installedByTap.get(tap.name) ?? 0}</dd>
                                    </dl>
                                )}
                                {missing ? (
                                    <>
                                        <h3>{missing.split(":")[1]}</h3>
                                        <p>
                                            {missing.startsWith("true:") ? "Cask" : "Formula"} ·{" "}
                                            {t(
                                                tap?.trusted === false && !tap.official
                                                    ? "tapRestricted"
                                                    : "tapHidden",
                                            )}
                                        </p>
                                    </>
                                ) : (
                                    !plan && <p>{t("choosePackage")}</p>
                                )}
                            </>
                        )}
                        {page === "services" && service && (
                            <>
                                <h2>
                                    <Server />
                                    {service.name}
                                </h2>
                                <p>{formula?.description}</p>
                                <dl>
                                    <dt>{t("stateLabel")}</dt>
                                    <dd>{t(statuses[service.status] ?? "unknown")}</dd>
                                    {service.user && (
                                        <>
                                            <dt>{t("serviceUser")}</dt>
                                            <dd>{service.user}</dd>
                                        </>
                                    )}
                                    {formula && (
                                        <>
                                            <dt>{t("version")}</dt>
                                            <dd>{formula.current}</dd>
                                            <dt>{t("taps")}</dt>
                                            <dd>{formula.tap}</dd>
                                        </>
                                    )}
                                    {service.exit_code !== undefined &&
                                        service.exit_code !== null && (
                                            <>
                                                <dt>{t("exitCode")}</dt>
                                                <dd>{service.exit_code}</dd>
                                            </>
                                        )}
                                </dl>
                                {service.file && (
                                    <div className="location">
                                        <h3>
                                            <FolderOpen />
                                            {t("location")}
                                        </h3>
                                        <code>{service.file}</code>
                                    </div>
                                )}
                            </>
                        )}
                        {page === "adopt" && (
                            <>
                                <h2>
                                    <Eye />
                                    {selectedAdopt?.p.name ?? t("adopt")}
                                </h2>
                                {selectedAdopt && (
                                    <>
                                        <p>{selectedAdopt.p.description}</p>
                                        <code>{selectedAdopt.path}</code>
                                    </>
                                )}
                            </>
                        )}
                        {page === "history" && entry && (
                            <>
                                <h2>
                                    <History />
                                    {t("history")}
                                </h2>
                                <pre>{entry.command}</pre>
                                <dl>
                                    <dt>{t("stateLabel")}</dt>
                                    <dd>{t(entry.state)}</dd>
                                    <dt>{t("operationTime")}</dt>
                                    <dd>
                                        {new Date(entry.time).toLocaleString(
                                            ["en", "ru", "uk"][lang],
                                        )}
                                    </dd>
                                </dl>
                            </>
                        )}
                        {hasConsole(page) && (
                            <>
                                <h2>
                                    <Terminal />
                                    {t("console")}
                                </h2>
                                {!running && !plan && !output && !error && <p>{t("chooseTool")}</p>}
                            </>
                        )}
                        {feedback}
                        {hint && <p className="tool-hint">{t(hint)}</p>}
                    </div>
                </Side>
            )}
        </>
    );
}
