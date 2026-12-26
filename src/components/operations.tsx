import {
    BrushCleaning,
    ChevronRight,
    Eye,
    FolderOpen,
    GitFork,
    PackageMinus,
    PlusCircle,
    RefreshCw,
    RotateCcw,
    Settings2,
    ShieldCheck,
    ShieldOff,
    Stethoscope,
    Terminal,
} from "lucide-react";
import { Dialog } from "radix-ui";
import * as React from "react";
import { useCallback, useState } from "react";

import { usePreference } from "@/appearance";
import type { Package, Tap } from "@/brew-package";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { labels, message } from "@/i18n";
import { publishIssue, useIssue } from "@/issues";
import { hasConsole } from "@/operation-types";

import { Brewfile } from "./brewfile";
import { DiskSummary } from "./disk-summary";
import { RowIcon } from "./media";
import { HistoryInfo, OperationHistory, useHistoryFilter } from "./operation-history";
import { ServiceInfo, ServiceList } from "./service-list";
import { Side, type SideProps } from "./side";
import { TapContents } from "./tap-contents";
import { TapControls } from "./tap-controls";
import { Action, commands } from "./tool-action";
import { ToolConsole } from "./tool-console";
import { Checkbox } from "./ui/checkbox";
import { DialogSurface } from "./ui/dialog";
import { EmptyState } from "./ui/selection";
import { type Page, request, useToolRows } from "./use-tool-rows";

type Key = keyof typeof labels;
function isLabel(value: string): value is Key {
    return Object.hasOwn(labels, value);
}

const noMembers: Package[] = [];
type Plan = { command: string; input: string; preview: string };
type Props = SideProps & {
    back?: () => void;
    adoptionPath: string;
    before: (guard: import("@/queue").Guard) => Promise<void>;
    inspect: (id: string) => void;
    selected: string;

    page: Page;
    lang: number;
    busy: boolean;
    setBusy: (v: "updating" | "loading" | null) => void;
    taps: Tap[] | null;
    setTaps: (rows: Tap[] | null) => void;
    applyTrust: (result: string) => string;
    refresh: (catalog: boolean) => Promise<void>;
    packages: Package[];
};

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
const brewOnly = ["brew"] as ["brew"];
const readOnly = new Set(["doctor", "config", "export"]);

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
export function Operations({
    back,
    adoptionPath,
    before,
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

    const [expanded, expand] = useState("");
    const [only, filter] = useState(true);
    const [grouped, group] = useState(false);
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
            expand(value === expanded && !grouped ? "" : value);
            inspect("");
            missingSet("");
        },
        [expanded, grouped, inspect],
    );
    const exitTap = useCallback(() => {
        inspect("");
        missingSet("");
    }, [inspect]);
    const pick = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            focusOn(e.currentTarget.value);
            reveal();
        },
        [reveal],
    );

    const [manualPath, setManualPath] = useState(adoptionPath);
    const changePath = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => setManualPath(e.target.value),
        [],
    );

    const [trace, setTrace] = useState("");
    const [running, setRunning] = useState(false);
    const [output, setOutput] = useState("");
    const [error, setError] = useState("");
    const { services, apps, history, loading, reload } = useToolRows(
        page,
        busy,
        taps,
        setTaps,
        setError,
    );
    useIssue("Homebrew · " + labels[page][lang], message(error, lang));
    const [interval, changeInterval] = usePreference("serviceRefresh", 2);
    const toggleInterval = useCallback(
        () => changeInterval(1 - interval),
        [changeInterval, interval],
    );
    React.useEffect(() => {
        if (page !== "services" || busy || loading || !interval) {
            return undefined;
        }
        const timer = window.setInterval(() => {
            if (!document.hidden && document.querySelector("main:not([hidden]) .operations")) {
                reload();
            }
        }, 60000);
        return () => window.clearInterval(timer);
    }, [page, busy, loading, interval, reload]);
    const [plan, setPlan] = useState<Plan>();
    const [checking, setChecking] = useState(false);
    const sequence = React.useRef(0);
    const queue = React.useRef(Promise.resolve());

    const cancel = useCallback(() => {
        setPlan(undefined);
        setTrace("");
    }, []);
    const input = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => setText(e.target.value),
        [],
    );
    const resetFile = useCallback(() => {
        cancel();
        setOutput("");
        setError("");
    }, [cancel]);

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
            setBusy(
                hasConsole(page)
                    ? "updating"
                    : isPreview || readOnly.has(command)
                      ? "loading"
                      : "updating",
            );
            cancel();
            setError("");
            setOutput("");
            try {
                if (
                    confirmed !== null &&
                    ["prune", "cleanup", "autoremove", "import"].includes(command)
                ) {
                    await before(command === "import" ? "batch" : "cleanup");
                }
                const id = hasConsole(page) ? crypto.randomUUID() : null;
                setTrace(id ?? "");
                setRunning(true);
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
                const failure = String(err) || labels.error[lang];
                setError(failure);
                publishIssue("Homebrew · " + labels[page][lang], message(failure, lang));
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
        [
            before,
            busy,
            loading,
            setBusy,
            cancel,
            lang,
            refresh,
            page,
            reload,
            reveal,
            inspect,
            applyTrust,
        ],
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
    const byTap = React.useMemo(() => {
        const counts = new Map<string, Package[]>();
        if (page === "taps") {
            for (const p of packages) {
                const members = counts.get(p.tap) ?? [];
                members.push(p);
                counts.set(p.tap, members);
            }
        }
        return counts;
    }, [page, packages]);
    const locked = busy || loading || (!!plan && page !== "adopt");

    const service = services.find((s) => s.name === focus) ?? services[0];

    const {
        rows: filteredHistory,
        controls: historyControls,
        reset: resetHistory,
        support,
    } = useHistoryFilter(history, lang);
    const entry = filteredHistory.find((h) => String(h.id) === focus) ?? filteredHistory[0];
    const tap = taps?.find((x) => x.name === expanded);
    const match = matches.find((x) => JSON.stringify([x.p.id, x.path]) === focus);
    const selectedAdopt =
        match ??
        (!focus
            ? adoptionPath
                ? matches.find((x) => x.path === adoptionPath)
                : matches[0]
            : undefined);
    const feedback = (
        <>
            {(trace || output) && !running && (!plan || page !== "clean") && (
                <details key={trace || output}>
                    <summary>{t("lastOperation")}</summary>
                    {output && (!trace || output !== t("done")) && (
                        <pre className="result">{output}</pre>
                    )}
                    {trace && <ToolConsole trace={trace} label={t("console")} />}
                </details>
            )}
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
                <PageHeader
                    back={page === "taps" && (selected || missing) ? exitTap : back}
                    backLabel={t("back")}
                    title={t(page)}
                    activity={loading || (!side && (running || checking)) ? t("loading") : ""}
                >
                    {page === "history" && support}
                    {page === "services" && (
                        <label className="flex items-center gap-2">
                            <Checkbox checked={!!interval} onCheckedChange={toggleInterval} />
                            {t("serviceRefresh")}
                        </label>
                    )}
                    {page === "taps" && (
                        <TapControls
                            lang={lang}
                            locked={locked}
                            only={only}
                            filter={filter}
                            grouped={grouped}
                            group={group}
                            run={perform}
                        />
                    )}
                    {page === "adopt" && (
                        <Dialog.Root open={manual} onOpenChange={dialog}>
                            <Dialog.Trigger asChild>
                                <Button variant="outline" disabled={locked}>
                                    <PlusCircle />
                                    {t("manual")}
                                </Button>
                            </Dialog.Trigger>
                            <DialogSurface>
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
                                        locked || !apps.includes(manualPath.trim()) || !text.trim()
                                    }
                                >
                                    <Eye />
                                    {t("preview")}
                                </Button>
                                <Dialog.Close asChild>
                                    <Button variant="outline">{t("cancel")}</Button>
                                </Dialog.Close>
                            </DialogSurface>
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
                </PageHeader>

                {!side && feedback}
                {page === "taps" && (
                    <>
                        {taps?.map((r) => {
                            const { name, trusted, official, formulae, casks } = r;
                            const members = byTap.get(name) ?? noMembers;
                            const count = members.filter((p) => p.current).length;
                            const Trust = official || trusted ? ShieldCheck : ShieldOff;
                            return (
                                <div className="tap-entry" key={name}>
                                    <div className="tap-head">
                                        <Button
                                            className="tap-toggle"
                                            variant="ghost"
                                            value={name}
                                            onClick={toggleTap}
                                            aria-expanded={grouped ? undefined : expanded === name}
                                            disabled={locked}
                                        >
                                            {!grouped && <ChevronRight />}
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
                                        <small title={t("installed")}>
                                            {count} / {formulae + casks}
                                            {!count && " · " + t("unusedTap")}
                                        </small>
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
                                    {(grouped || expanded === name) && (
                                        <TapContents
                                            tap={r}
                                            packages={members}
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
                    <ServiceList
                        lang={lang}
                        locked={locked}
                        perform={perform}
                        services={services}
                        service={service}
                        loading={loading}
                        pick={pick}
                    />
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
                        {!matches.length && !busy && <EmptyState>{t("empty")}</EmptyState>}
                    </>
                )}
                {page === "bundle" && (
                    <Brewfile
                        lang={lang}
                        locked={locked}
                        perform={perform}
                        resetFile={resetFile}
                        setError={setError}
                    />
                )}
                {page === "clean" && (
                    <DiskSummary lang={lang} paused={busy} ids={brewOnly} cleanup />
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
                        {historyControls}
                        <OperationHistory
                            lang={lang}
                            history={filteredHistory}
                            filtered={history.length > 0}
                            reset={resetHistory}
                            loading={loading}
                            side={side}
                            entry={entry}
                            pick={pick}
                        />
                    </>
                )}
            </section>
            {side && (
                <Side
                    label={t("details")}
                    drag={drag}
                    activity={running || checking ? t("updating") : undefined}
                >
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
                                        <dd>
                                            {byTap.get(tap.name)?.filter((p) => p.current).length ??
                                                0}
                                        </dd>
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
                            <ServiceInfo lang={lang} service={service} packages={packages} />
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
                        {page === "history" && entry && <HistoryInfo lang={lang} entry={entry} />}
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
