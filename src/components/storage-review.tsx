import { invoke } from "@tauri-apps/api/core";
import * as React from "react";

import type { Package } from "@/brew-package";
import { formatSize } from "@/format-size";
import {
    cachedInventory,
    type Entry,
    readInventory,
    useInventoryRevision,
} from "@/global-inventory";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";

import { type Manager, managers } from "./managers";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { EmptyState } from "./ui/selection";

type Context = {
    ids: Manager[];
    installed: Package[];
    lang: number;
    busy: boolean;
    python?: string;
};
type CopyInfo = { path: string; target: string; bytes: number; first: boolean };
type Copies = Record<string, CopyInfo[]>;
type Candidate = { source: string; path: string; bytes: number };
type SpaceReport = {
    files: Candidate[];
    copies?: Copies;
    unused?: string;
    cleanup?: string;
    models?: Entry[];
};
function buildProviders(ids: Manager[], installed: Package[], python?: string) {
    const roots = new Map<string, string>();
    const paths = new Map<string, string>();
    const executables = new Map<string, string>();
    for (const p of installed) {
        if (p.location) {
            roots.set(p.location, "Homebrew · " + p.name + " " + p.current);
        }
    }
    for (const m of ids) {
        for (const p of cachedInventory(m, m === "pip" ? python : undefined)?.items ?? []) {
            if (!p.path) {
                continue;
            }
            const label = managers[m][0] + " · " + p.name + " " + p.current;
            if (!paths.has(p.path)) {
                paths.set(p.path, label);
            }
            for (const cmd of p.detail.split(/[,\s]+/u)) {
                if (cmd) {
                    executables.set(p.path + "/" + cmd, label);
                }
            }
        }
    }
    return { roots, paths, executables };
}
type Providers = ReturnType<typeof buildProviders>;
function provider({ path, target }: CopyInfo, { roots, paths, executables }: Providers) {
    const file = target.slice(target.lastIndexOf("/"));
    let matchPath = paths.get(target) ?? paths.get(path);
    for (let i = target.lastIndexOf("/"); i > 0; i = target.lastIndexOf("/", i - 1)) {
        const folder = target.slice(0, i);
        const brew = roots.get(folder);
        if (brew) {
            return brew;
        }
        matchPath ??= executables.get(folder + file);
    }
    if (matchPath) {
        return matchPath;
    }
    const match = /\/(Cellar|mise\/installs)\/([^/]+)\/([^/]+)\//u.exec(target);
    if (match) {
        return (match[1] === "Cellar" ? "Homebrew" : "mise") + " · " + match[2] + " " + match[3];
    }
    const py = /\/\.pyenv\/versions\/([^/]+)\//u.exec(target);
    if (py) {
        return "pyenv · " + py[1];
    }
    return undefined;
}
function CopyGroup({
    name,
    files,
    lang,
    index,
    initial,
}: {
    name: string;
    files: CopyInfo[];
    lang: number;
    index: Providers;
    initial: boolean;
}) {
    const [expanded, expand] = React.useState(initial);
    const toggle = React.useCallback(
        (e: React.SyntheticEvent<HTMLDetailsElement>) => expand(e.currentTarget.open),
        [],
    );
    return (
        <details className="command-group" open={expanded} onToggle={toggle}>
            <summary>
                <strong>{name}</strong> · {files.length} ·{" "}
                {formatSize(
                    files.reduce((sum, p) => sum + p.bytes, 0),
                    lang,
                )}
            </summary>
            {expanded &&
                files.map((p) => (
                    <div key={p.path} className="maintenance-row">
                        <div>
                            <strong>{provider(p, index) ?? labels.unknown[lang]}</strong>
                            <code>{p.path}</code>
                            {p.path !== p.target && <small>→ {p.target}</small>}
                        </div>
                        {p.first && <strong className="path-tag">{labels.searchPath[lang]}</strong>}
                        <span>{formatSize(p.bytes, lang)}</span>
                    </div>
                ))}
        </details>
    );
}
function CopiesList({ data, context }: { data: Copies; context: Context }) {
    const [query, edit] = React.useState("");
    const t = (k: keyof typeof labels) => labels[k][context.lang];
    const change = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => edit(e.currentTarget.value),
        [],
    );
    const { ids, installed, python, lang } = context;
    const revision = useInventoryRevision();
    const providers = React.useMemo(
        () => ({ index: buildProviders(ids, installed, python), revision }),
        [ids, installed, python, revision],
    );
    const entries = React.useMemo(() => Object.entries(data), [data]);
    const search = query.trim().toLowerCase();
    const matches = entries.filter(([name]) => name.toLowerCase().includes(search));
    const reset = React.useCallback(() => edit(""), []);
    if (!entries.length) {
        return <EmptyState>{t("noConflicts")}</EmptyState>;
    }
    return (
        <>
            <p>{t("conflictHint")}</p>
            <div className="work-tools">
                <Input
                    type="search"
                    value={query}
                    onChange={change}
                    aria-label={t("searchCommand")}
                    placeholder={t("searchCommand")}
                />
                <span className="muted">
                    {t("shownRows")} · {matches.length} / {entries.length}
                </span>
            </div>
            {!matches.length && (
                <EmptyState reset={reset} label={t("clearSearch")}>
                    {t("empty")} · «{query}»
                </EmptyState>
            )}
            {matches.map(([name, files], i) => (
                <CopyGroup
                    key={name}
                    name={name}
                    lang={lang}
                    files={files}
                    index={providers.index}
                    initial={i === 0}
                />
            ))}
        </>
    );
}
export function CommandCopies(props: Context) {
    const [data, set] = React.useState<{ revision: number; copies: Copies }>();
    const [error, fail] = React.useState("");
    const [revision, retry] = React.useReducer((v: number) => v + 1, 0);
    const refresh = React.useCallback(() => {
        fail("");
        retry();
    }, []);
    useIssue(labels.conflictView[props.lang], error);
    React.useEffect(() => {
        let active = true;
        void invoke<Copies>("command_conflicts")
            .then((result) => {
                if (active) {
                    set({ revision, copies: result ?? {} });
                    fail("");
                }
                return undefined;
            })
            .catch((err) => {
                if (active) {
                    fail(String(err));
                }
            });
        return () => {
            active = false;
        };
    }, [revision]);
    return (
        <>
            {error ? (
                <EmptyState reset={refresh} label={labels.retryCheck[props.lang]}>
                    {labels.noData[props.lang]}
                </EmptyState>
            ) : data?.revision === revision ? (
                <>
                    <Button variant="outline" size="sm" onClick={refresh}>
                        {labels.refresh[props.lang]}
                    </Button>
                    <CopiesList data={data.copies} context={props} />
                </>
            ) : (
                labels.checking[props.lang]
            )}
        </>
    );
}

const dryRun = (tool: string) => invoke<string>("tool", { tool, input: "", confirmed: null });
export function SpaceReview(props: Context) {
    const { ids, lang, busy } = props;
    const [report, show] = React.useState<SpaceReport>();
    const [pending, wait] = React.useState(false);
    const [error, fail] = React.useState("");
    const t = (k: keyof typeof labels) => labels[k][lang];
    useIssue(t("spaceReview"), error);
    const run = React.useCallback(async () => {
        const enabled = ids.slice();
        wait(true);
        fail("");
        show(undefined);
        const failures: string[] = [];
        const partial = (err: unknown) => {
            failures.push(String(err));
            return undefined;
        };
        try {
            const files = await invoke<Candidate[]>("space_candidates", { enabled }).catch(partial);
            const copies = await invoke<Copies>("command_conflicts").catch(partial);
            const cleanup = enabled.includes("brew")
                ? await dryRun("cleanup").catch(partial)
                : undefined;
            const unused = enabled.includes("brew")
                ? await dryRun("autoremove").catch(partial)
                : undefined;
            let models: Entry[] | undefined;
            if (enabled.includes("ollama")) {
                const local = await readInventory("ollama", undefined, false).catch(partial);
                const resident = await invoke<string[]>("resident_models").catch(partial);
                if (local && resident) {
                    models = local.items.filter((p) => !resident.includes(p.id));
                }
            }
            show({ files: files ?? [], copies, cleanup, unused, models });
        } finally {
            fail(failures.join("\n"));
            wait(false);
        }
    }, [ids]);
    return (
        <>
            <p>{t("spaceHint")}</p>
            <Button disabled={busy || pending} onClick={run}>
                {t(pending ? "checking" : "spaceScan")}
            </Button>
            {report && (
                <>
                    {report.files.map((row) => (
                        <div className="maintenance-row" key={row.path}>
                            <div>
                                <strong>
                                    {row.source === "formula"
                                        ? t("oldFormula")
                                        : row.source === "brewCache"
                                          ? t("brewCache")
                                          : row.source + " · " + t("cacheFiles")}
                                </strong>
                                <code>{row.path}</code>
                            </div>
                            <span>{formatSize(row.bytes, lang)}</span>
                        </div>
                    ))}
                    {report.cleanup !== undefined && (
                        <details>
                            <summary>{t("cleanup")}</summary>
                            <pre>{report.cleanup || "—"}</pre>
                        </details>
                    )}
                    {report.unused !== undefined && (
                        <details>
                            <summary>{t("unneeded")}</summary>
                            <pre>{report.unused || "—"}</pre>
                        </details>
                    )}
                    {report.models && (
                        <details>
                            <summary>
                                Ollama · {t("inactiveModels")} · {report.models.length}
                            </summary>
                            <small>{t("inactiveHint")}</small>
                            {report.models.map((p) => (
                                <p key={p.id}>
                                    {p.name} · {p.current}
                                </p>
                            ))}
                        </details>
                    )}
                    {report.copies ? (
                        <ConflictSummary copies={report.copies} context={props} />
                    ) : (
                        <EmptyState reset={busy ? undefined : run} label={t("retryCheck")}>
                            {t("conflictView")} · {t("noData")}
                        </EmptyState>
                    )}
                </>
            )}
        </>
    );
}
function ConflictSummary({ copies, context }: { copies: Copies; context: Context }) {
    const [open, set] = React.useState(false);
    const toggle = React.useCallback(
        (e: React.SyntheticEvent<HTMLDetailsElement>) => set(e.currentTarget.open),
        [],
    );
    return (
        <details onToggle={toggle}>
            <summary>
                {labels.conflictView[context.lang]} · {Object.keys(copies).length}
            </summary>
            {open && <CopiesList data={copies} context={context} />}
        </details>
    );
}
