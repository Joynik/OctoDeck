import { invoke } from "@tauri-apps/api/core";
import {
    Archive,
    Beer,
    Box,
    Boxes,
    CircleArrowUp,
    Ellipsis,
    ExternalLink,
    History,
    Info,
    Newspaper,
    Package,
    PackagePlus,
    Pin,
    PinOff,
    RefreshCw,
    Search,
    Star,
    Store,
    Terminal,
    Trash2,
    WandSparkles,
} from "lucide-react";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import { labels } from "@/i18n";
import { useIssue } from "@/issues";
import { save, saved } from "@/preferences";

import { RegistryInfo } from "./registry-info";
import { Side, type SideProps } from "./side";
import { SkillInfo } from "./skill-info";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuLabel } from "./ui/dropdown-menu";
import { Input } from "./ui/input";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "./ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

const managers = {
    brew: ["Homebrew", Beer],
    cargo: ["Cargo", Box],
    uv: ["uv tool", Terminal],
    uvx: ["uvx", Archive],
    bun: ["Bun", Package],
    npm: ["npm", Boxes],
    npx: ["npx", Archive],
    mas: ["Mac App Store", Store],
    skills: ["skills.sh", WandSparkles],
} as const;
export type Manager = keyof typeof managers;
const views = {
    installed: Box,
    updates: CircleArrowUp,
    catalog: PackagePlus,
    favorites: Star,
    news: Newspaper,
    history: History,
};
export type View = keyof typeof views;
function isView(v: string): v is View {
    return Object.hasOwn(views, v);
}
const viewNames = Object.keys(views).filter(isView);
type Locale = { lang: number };
type Nav = Locale & {
    manager: Manager;
    view: View;
    busy: boolean;
    choose: (m: Manager) => void;
    go: (v: View) => void;
};
export function Managers({ lang, manager, view, busy, choose, go }: Nav) {
    const Icon = managers[manager][1];
    const visit = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            const v = e.currentTarget.value;
            if (isView(v)) {
                go(v);
            }
        },
        [go],
    );
    return (
        <>
            <Select disabled={busy} value={manager} onValueChange={choose}>
                <SelectTrigger
                    className="manager"
                    title={managers[manager][0]}
                    aria-label={labels.manager[lang]}
                >
                    <Icon />
                    <SelectValue>{managers[manager][0]}</SelectValue>
                </SelectTrigger>
                <SelectContent
                    position="popper"
                    side="bottom"
                    align="start"
                    avoidCollisions={false}
                    className="manager-options"
                >
                    <SelectGroup>
                        {Object.entries(managers).map(([key, [name, SymbolIcon]]) => (
                            <SelectItem key={key} value={key}>
                                <SymbolIcon />
                                {name}
                            </SelectItem>
                        ))}
                    </SelectGroup>
                </SelectContent>
            </Select>
            {manager !== "brew" && (
                <div className="group-nav">
                    <small>{labels.globalScope[lang]}</small>
                    {viewNames.map((v) => {
                        const SymbolIcon = views[v];
                        const name =
                            labels[
                                v === "installed" && manager === "uvx"
                                    ? "uvxCache"
                                    : manager === "npx" && v === "installed"
                                      ? "npxCache"
                                      : v
                            ][lang];
                        return (
                            <Button
                                key={v}
                                title={name}
                                aria-label={name}
                                value={v}
                                onClick={visit}
                                disabled={busy}
                                aria-current={v === view ? "page" : undefined}
                                variant={v === view ? "secondary" : "ghost"}
                            >
                                <SymbolIcon />
                                <span>{name}</span>
                            </Button>
                        );
                    })}
                </div>
            )}
        </>
    );
}
type Entry = {
    name: string;
    id: string;
    current: string;
    latest: string;
    detail: string;
    path: string;
    managed: boolean;
    upgradable: boolean;
    pinned?: boolean;
    origin?: string;
    cached?: string[];
    cached_paths?: string[];
};
type Inventory = { items: Entry[]; notice: string };
type Operation = "pin" | "unpin" | "install" | "upgrade" | "remove" | "check";
type Plan = { op: Operation; id: string; command: string };
type Info = {
    developerName?: string;
    releaseNotes?: string;
    version?: string;
    description?: string;
    fileSizeBytes?: number;
    minimumOSVersion?: string;
};
function StoreInfo({ id, lang }: { id: string } & Locale) {
    const [info, set] = useState<Info>();
    const [failed, fail] = useState("");
    useIssue("Mac App Store · " + id, failed);
    useEffect(() => {
        let active = true;
        void invoke<Info>("store_info", { id })
            .then((data) => active && set(data))
            .catch((e: unknown) => active && fail(String(e)));
        return () => {
            active = false;
        };
    }, [id]);
    if (!info) {
        return failed ? null : <p>{labels.checking[lang]}</p>;
    }
    return (
        <>
            <dl>
                <dt>{labels.publisher[lang]}</dt>
                <dd>{info.developerName}</dd>
                <dt>{labels.latest[lang]}</dt>
                <dd>{info.version}</dd>
                <dt>macOS</dt>
                <dd>{info.minimumOSVersion}</dd>
                {!!info.fileSizeBytes && (
                    <>
                        <dt>MiB</dt>
                        <dd>{(info.fileSizeBytes / 1048576).toFixed(1)}</dd>
                    </>
                )}
            </dl>
            <p>{info.description}</p>
            {info.releaseNotes && (
                <>
                    <h3>{labels.release[lang]}</h3>
                    <p>{info.releaseNotes}</p>
                </>
            )}
        </>
    );
}
function identity(m: Manager, p: Entry) {
    if (m === "npx") {
        return p.name;
    }
    if (m === "skills" && !p.id.startsWith("https://") && p.detail.split("/").length === 2) {
        return "https://skills.sh/" + p.detail + "/" + p.id;
    }
    return p.id;
}
const keyFor = (m: Manager, p: Entry) => m + ":" + identity(m, p);
function bookmarked(m: Manager, stars: string[], items: Entry[]): Entry[] {
    return stars
        .filter((k) => k.startsWith(m + ":"))
        .map((k) => {
            const id = k.slice(m.length + 1);
            return (
                items.find((p) => keyFor(m, p) === k) ?? {
                    id,
                    name: m === "skills" ? (id.split("/").at(-1) ?? id) : id,
                    current: "",
                    latest: "",
                    path: "",
                    detail: m === "skills" ? id.split("/").slice(3, 5).join("/") : "",
                    managed: m !== "skills" || id.startsWith("https://skills.sh/"),
                    upgradable: false,
                }
            );
        });
}
type RunAction = (op: Operation | "open" | "details", id: string, focus: string) => Promise<void>;
function PackageControls({
    entry,
    focus,
    manager,
    installed,
    disabled,
    lang,
    run,
    menu = false,
}: Locale & {
    entry: Entry;
    focus: string;
    manager: Manager;
    installed: boolean;
    disabled: boolean;
    run: RunAction;
    menu?: boolean;
}) {
    const t = (key: keyof typeof labels) => labels[key][lang];
    const { id, name, pinned, managed, upgradable } = entry;
    const npx = manager === "npx";
    const uvx = manager === "uvx";
    const store = manager === "mas";
    const act = useCallback(
        (e: React.MouseEvent<HTMLElement>) => {
            const op = e.currentTarget.dataset.op;
            if (
                op === "details" ||
                op === "open" ||
                op === "install" ||
                op === "upgrade" ||
                op === "remove" ||
                op === "pin" ||
                op === "unpin"
            ) {
                void run(op, id, focus);
            }
        },
        [run, id, focus],
    );
    const actions: { op: Parameters<RunAction>[0]; label: string; icon: typeof Info }[] = [];
    if (store) {
        actions.push({ op: "open", label: "App Store", icon: ExternalLink });
    } else if (managed && !installed) {
        actions.push({
            op: "install",
            label: t(npx || uvx ? "cacheAdd" : "install"),
            icon: PackagePlus,
        });
    } else if (managed) {
        if (upgradable) {
            actions.push({ op: "upgrade", label: t("upgrade"), icon: CircleArrowUp });
        }
        if (npx || uvx) {
            actions.push({
                op: pinned ? "unpin" : "pin",
                label: t(pinned ? "unpin" : "pin"),
                icon: pinned ? PinOff : Pin,
            });
        }
        actions.push({
            op: "remove",
            label: t(uvx ? "cleanDownloads" : npx ? "evict" : "remove"),
            icon: Trash2,
        });
    }
    if (menu) {
        return (
            <DropdownMenu label={t("actions") + " · " + name} icon={Ellipsis}>
                <DropdownMenuLabel>
                    {name} · {entry.current || managers[manager][0]}
                </DropdownMenuLabel>
                <DropdownMenuItem disabled={disabled} data-op="details" onClick={act}>
                    <Info />
                    {t("details")}
                </DropdownMenuItem>
                {actions.map(({ op, label, icon: Icon }) => (
                    <DropdownMenuItem key={op} disabled={disabled} data-op={op} onClick={act}>
                        <Icon className={op === "remove" ? "danger" : undefined} />
                        {label}
                    </DropdownMenuItem>
                ))}
            </DropdownMenu>
        );
    }
    const buttons = actions.map(({ op, label, icon: Icon }) => (
        <Button
            key={op}
            data-op={op}
            value={op}
            variant={op === "remove" || op === "pin" || op === "unpin" ? "outline" : "default"}
            onClick={act}
            disabled={disabled}
        >
            <Icon className={op === "remove" ? "danger" : undefined} />
            {label}
        </Button>
    ));
    return (
        <>
            <div className="primary-actions">
                {!actions.length && <small>{t("readOnly")}</small>}
                {buttons.filter((_, i) => !["pin", "unpin"].includes(actions[i].op))}
            </div>
            {buttons.filter((_, i) => ["pin", "unpin"].includes(actions[i].op))}
        </>
    );
}
function CachedVersions({
    item,
    lang,
    disabled,
    pinVersion,
}: Locale & { item: Entry; disabled: boolean; pinVersion: (id: string, version: string) => void }) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const selectedId = item?.id ?? "";
    const chooseCached = useCallback(
        (version: string) => pinVersion(selectedId, version === "auto" ? "" : version),
        [pinVersion, selectedId],
    );
    return (
        <>
            <div className="batch">
                <small>{t("cachedVersions")}</small>
                <Select
                    value={item.pinned ? item.current : "auto"}
                    onValueChange={chooseCached}
                    disabled={disabled}
                >
                    <SelectTrigger aria-label={t("cachedVersions")}>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectGroup>
                            <SelectItem value="auto">{t("automatic")}</SelectItem>
                            {item.cached?.map((v) => (
                                <SelectItem value={v} key={v}>
                                    {v}
                                </SelectItem>
                            ))}
                        </SelectGroup>
                    </SelectContent>
                </Select>
            </div>
            <pre>
                uvx --isolated --from {item.name}
                {item.pinned ? "==" + item.current : ""} {item.detail.split(",")[0]}
            </pre>
        </>
    );
}

export function GlobalPackages({
    lang,
    manager,
    view,
    side,
    drag,
    reveal,
    busy,
    setBusy,
    following,
    toggle,
}: Locale &
    SideProps & {
        manager: Manager;
        following: string[];
        toggle: (repository: string) => void;
        view: View;
        busy: boolean;
        setBusy: (v: "updating" | null) => void;
    }) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const [data, receive] = useState<Inventory>();
    const [catalog, results] = useState<Entry[]>();
    const [query, search] = useState("");
    const [focus, select] = useState("");
    const [plan, preview] = useState<Plan>();

    const [message, report] = useState("");
    const [error, fail] = useState("");
    const [pending, wait] = useState(true);
    const [checking, markChecking] = useState(false);
    const [stars, setStars] = useState(() => saved("globalFavorites"));
    const [pins, setPins] = useState(() => saved("uvxPins"));
    const [checked, setChecked] = useState(false);
    const npx = manager === "npx";
    const uvx = manager === "uvx";
    const skills = manager === "skills";

    const store = manager === "mas";
    const browse = view === "catalog";
    const updates = view === "updates";
    const shouldCheck = !skills && (updates || view === "installed" || view === "favorites");
    const generation = React.useRef(0);
    const selection = React.useRef(0);
    const Icon = managers[manager][1];
    const load = useCallback(
        async (check: boolean) => {
            const ticket = ++generation.current;
            try {
                const first = await invoke<Inventory>("inventory_global", {
                    manager,
                    updates: check && updates,
                });
                if (ticket !== generation.current) {
                    return;
                }
                receive(first);
                fail(first.notice);
                if (check && !updates && first.items.length) {
                    wait(false);
                    markChecking(true);
                    const fresh = await invoke<Inventory>("inventory_global", {
                        manager,
                        updates: true,
                    });
                    if (ticket !== generation.current) {
                        return;
                    }
                    receive(fresh);
                    fail(fresh.notice);
                    setChecked(!fresh.notice);
                } else {
                    setChecked(check && !first.notice);
                }
            } catch (err) {
                if (ticket === generation.current) {
                    fail(String(err));
                }
            } finally {
                if (ticket === generation.current) {
                    markChecking(false);
                    wait(false);
                }
            }
        },
        [manager, updates],
    );
    useEffect(() => {
        const timer = window.setTimeout(() => void load(shouldCheck), 0);
        return () => {
            window.clearTimeout(timer);
        };
    }, [load, shouldCheck]);
    const refresh = useCallback(() => {
        wait(true);
        preview(undefined);
        report("");
        void load(shouldCheck);
    }, [load, shouldCheck]);
    const edit = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
        search(e.target.value);
        preview(undefined);
        results(undefined);
        select("");
        report("");
    }, []);
    const lookup = useCallback(
        async (e: React.FormEvent) => {
            e.preventDefault();
            if (!query.trim() || pending) {
                return;
            }
            wait(true);
            fail("");
            try {
                results(await invoke<Entry[]>("search_global", { manager, query }));
                reveal();
            } catch (err) {
                fail(String(err));
            } finally {
                wait(false);
            }
        },
        [manager, query, pending, reveal],
    );
    const pinVersion = useCallback(
        (id: string, v: string) => {
            const next = pins.filter((k) => !k.startsWith(id + "="));
            if (v) {
                next.push(id + "=" + v);
            }
            save("uvxPins", next);
            setPins(next);
        },
        [pins],
    );
    const inventory = (data?.items ?? []).map((p) => {
        if (!uvx || !p.cached) {
            return p;
        }
        const v = pins.find((k) => k.startsWith(p.id + "="))?.split("=")[1];
        const index = v ? p.cached.indexOf(v) : -1;
        if (index < 0 || !v) {
            return p;
        }
        return Object.assign({}, p, {
            current: v,
            pinned: true,
            path: p.cached_paths?.[index] ?? p.path,
            latest: "",
            upgradable: false,
        });
    });
    const favorites = view === "favorites";
    const rows = (
        browse ? (catalog ?? []) : favorites ? bookmarked(manager, stars, inventory) : inventory
    ).filter(
        (p) =>
            (!updates || p.latest) &&
            (view !== "favorites" || stars.includes(keyFor(manager, p))) &&
            (browse ||
                [p.id, p.name, p.detail]
                    .join(" ")
                    .toLowerCase()
                    .includes(query.trim().toLowerCase())),
    );
    const raw = rows.find((p) => p.id === focus) ?? rows[0];
    const resolve = (p: Entry) =>
        browse ? (inventory.find((v) => keyFor(manager, v) === keyFor(manager, p)) ?? p) : p;
    const item = raw && resolve(raw);
    const registry =
        manager === "cargo"
            ? "cargo"
            : manager === "uv" || uvx
              ? "uv"
              : npx || manager === "npm" || manager === "bun"
                ? "npm"
                : null;
    const publicItem =
        item &&
        (!item.current ||
            (manager === "uv"
                ? !item.origin || item.origin.startsWith("==")
                : uvx
                  ? item.managed
                  : manager === "cargo" || manager === "npm"
                    ? item.upgradable || !item.managed
                    : true));
    const skillId = skills && item ? identity(manager, item) : "";
    const choose = useCallback(
        (e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>) => {
            if (
                !(e.target instanceof Element) ||
                !e.currentTarget.contains(e.target) ||
                e.target.closest(".row-actions")
            ) {
                return;
            }
            if ("key" in e) {
                if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) {
                    return;
                }
                e.preventDefault();
            }
            selection.current++;
            select(e.currentTarget.dataset.id ?? "");
            preview(undefined);
            report("");
            reveal();
        },
        [reveal],
    );
    const star = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            e.stopPropagation();
            const key = e.currentTarget.value;
            const next = stars.includes(key) ? stars.filter((s) => s !== key) : [...stars, key];
            save("globalFavorites", next);
            setStars(next);
        },
        [stars],
    );
    const cancel = useCallback(() => preview(undefined), []);
    const run = useCallback<RunAction>(
        async (op, id, rowId) => {
            if (op === "open") {
                void invoke("open_website", {
                    address: "https://apps.apple.com/app/id" + id,
                }).catch((err) => fail(String(err)));
                return;
            }
            const selected = ++selection.current;
            select(rowId);
            preview(undefined);
            report("");
            reveal();
            if (op === "details") {
                return;
            }
            if (uvx && (op === "pin" || op === "unpin")) {
                const cached = data?.items.find((p) => p.id === id);
                if (cached) {
                    pinVersion(id, op === "pin" ? cached.current : "");
                }
                return;
            }
            generation.current++;
            markChecking(false);
            fail("");
            wait(true);
            try {
                const command = await invoke<string>("global_action", {
                    manager,
                    op,
                    id,
                    confirmed: null,
                });
                if (selected === selection.current) {
                    preview({ op, id, command });
                }
            } catch (err) {
                if (selected === selection.current) {
                    fail(String(err));
                }
            } finally {
                wait(false);
            }
        },
        [manager, reveal, uvx, data, pinVersion],
    );
    const begin = useCallback(() => void run("check", "", ""), [run]);
    const confirm = useCallback(async () => {
        if (!plan) {
            return;
        }
        setBusy("updating");
        fail("");
        preview(undefined);
        try {
            const output = await invoke<string>("global_action", {
                manager,
                op: plan.op,
                id: plan.id,
                confirmed: plan.command,
            });
            report(output || labels.done[lang]);
            if (plan.op === "check") {
                receive(
                    (prev) =>
                        prev && {
                            ...prev,
                            items: prev.items.map((p) => ({
                                ...p,
                                latest: output.includes("↑ " + p.id + " has an update") ? "↑" : "",
                            })),
                        },
                );
                setChecked(true);
            } else {
                await load(shouldCheck);
            }
        } catch (err) {
            fail(String(err));
        } finally {
            setBusy(null);
        }
    }, [plan, setBusy, manager, load, shouldCheck, lang]);
    const missed =
        npx && error.startsWith("npm view: ") ? error.slice("npm view: ".length).split(", ") : [];
    useIssue(
        managers[manager][0],
        missed.length
            ? t("uncheckedPackages") + " · " + missed.length + "\n" + missed.join("\n")
            : error === "diskDenied"
              ? t("diskDenied")
              : error === "skillExists"
                ? t("skillExists")
                : error === "skillLink"
                  ? t("skillLink")
                  : error === "invalid"
                    ? t("exactPackage")
                    : error === "stale"
                      ? t("stale")
                      : error,
    );
    const disabled = pending || busy;
    const hint = manager === "uv" || uvx ? "exactPackage" : skills ? "searchSkills" : "search";
    return (
        <>
            <section className="global-packages">
                <div className="bar">
                    <h1>
                        {t(
                            uvx && view === "installed"
                                ? "uvxCache"
                                : npx && view === "installed"
                                  ? "npxCache"
                                  : view,
                        )}
                    </h1>
                    <small>{rows.length}</small>
                    {!browse && (
                        <Button
                            size="icon"
                            variant="ghost"
                            title={t("refresh")}
                            aria-label={t("refresh")}
                            onClick={refresh}
                            disabled={disabled || checking}
                        >
                            <RefreshCw className={pending || checking ? "animate-spin" : ""} />
                        </Button>
                    )}
                </div>
                {browse ? (
                    <form className="bar flex-wrap" onSubmit={lookup}>
                        <Input
                            className="flex-1"
                            disabled={disabled}
                            value={query}
                            onChange={edit}
                            placeholder={t(hint)}
                            aria-label={t(hint)}
                        />
                        <Button type="submit" disabled={disabled || !query.trim()}>
                            <Search />
                            {t("search")}
                        </Button>
                    </form>
                ) : (
                    <div className="bar">
                        <div className="search">
                            <Search />
                            <Input
                                type="search"
                                aria-label={t("search")}
                                placeholder={t("search")}
                                value={query}
                                onChange={edit}
                                disabled={disabled}
                            />
                        </div>
                        {skills && updates && (
                            <Button
                                value="check"
                                onClick={begin}
                                disabled={disabled || !data?.items.some((p) => p.managed)}
                            >
                                {t("checkGlobal")}
                            </Button>
                        )}
                    </div>
                )}
                {npx && <p>{t("cacheHint")}</p>}
                {uvx && <p>{t("uvxHint")}</p>}
                {skills && browse && <p>{t("skillHint")}</p>}
                {skills && updates && !checked && <p>{t("skillCheck")}</p>}
                {store && <p>{t("storeHint")}</p>}
                {(pending || checking) && <output>{t("checking")}</output>}
                {!rows.length &&
                    !pending &&
                    !error &&
                    (!browse || catalog) &&
                    !(skills && updates && !checked) && (
                        <p>{t(updates && checked ? "nothing" : "empty")}</p>
                    )}
                <div className="scroll">
                    {!!rows.length && (
                        <Table className="inventory">
                            <TableHeader>
                                <TableRow>
                                    <TableHead>{t("name")}</TableHead>
                                    <TableHead>
                                        {t(skills && browse ? "installs" : "version")}
                                    </TableHead>
                                    <TableHead aria-label={t("actions")} />
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {rows.map((p) => {
                                    const favorite = stars.includes(keyFor(manager, p));
                                    const entry = resolve(p);
                                    return (
                                        <TableRow
                                            key={p.id}
                                            data-id={p.id}
                                            data-state={raw?.id === p.id ? "selected" : undefined}
                                            tabIndex={0}
                                            onKeyDown={choose}
                                            onClick={choose}
                                        >
                                            <TableCell>
                                                <div className="pkg">
                                                    <Icon />
                                                    <div className="identity">
                                                        <div>
                                                            <b title={p.name}>{p.name}</b>
                                                            {p.pinned && (
                                                                <span className="tag pinned">
                                                                    <Pin />
                                                                    {t("pinned")}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <small>
                                                            {p.detail ||
                                                                p.path ||
                                                                managers[manager][0]}
                                                        </small>
                                                    </div>
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="version">
                                                    <span>{p.current}</span>
                                                    {!!p.latest && (
                                                        <strong>
                                                            {p.current && <CircleArrowUp />}
                                                            {p.latest}
                                                        </strong>
                                                    )}
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <div className="row-actions">
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="star"
                                                        aria-label={t("favorites") + " · " + p.name}
                                                        aria-pressed={favorite}
                                                        value={keyFor(manager, p)}
                                                        onClick={star}
                                                    >
                                                        <Star />
                                                    </Button>
                                                    <PackageControls
                                                        menu
                                                        entry={entry}
                                                        focus={p.id}
                                                        manager={manager}
                                                        installed={inventory.includes(entry)}
                                                        disabled={disabled}
                                                        lang={lang}
                                                        run={run}
                                                    />
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    )}
                </div>
            </section>
            {side && (
                <Side label={t("details")} drag={drag}>
                    <div className="tool-info">
                        {plan ? (
                            <div className="plan">
                                <h2>{t("preview")}</h2>
                                <pre>{plan.command}</pre>
                                {npx && (plan.op === "pin" || plan.op === "unpin") && (
                                    <p>{t("cacheSwitch")}</p>
                                )}
                                {uvx && (
                                    <p>{t(plan.op === "remove" ? "uvxCleanHint" : "uvxPrepare")}</p>
                                )}
                                {skills && <p>{t("npxHint")}</p>}
                                {skills && plan.op === "remove" && <p>{t("skillRemoval")}</p>}
                                <div className="batch">
                                    <Button disabled={disabled} onClick={confirm}>
                                        {t("confirm")}
                                    </Button>
                                    <Button variant="outline" disabled={disabled} onClick={cancel}>
                                        {t("cancel")}
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <>
                                {message && <pre className="result">{message}</pre>}
                                {item && (
                                    <>
                                        <h2>
                                            <Icon />
                                            {item.name}
                                        </h2>
                                        <PackageControls
                                            entry={item}
                                            focus={raw?.id ?? item.id}
                                            manager={manager}
                                            installed={inventory.includes(item)}
                                            disabled={disabled}
                                            lang={lang}
                                            run={run}
                                        />
                                        {uvx && item.managed && item.cached && (
                                            <CachedVersions
                                                item={item}
                                                lang={lang}
                                                pinVersion={pinVersion}
                                                disabled={disabled}
                                            />
                                        )}
                                        <dl>
                                            {!skills && (
                                                <>
                                                    <dt>ID</dt>
                                                    <dd>{item.id}</dd>
                                                </>
                                            )}
                                            {item.origin && (
                                                <>
                                                    <dt>{t("downloadSource")}</dt>
                                                    <dd>{item.origin}</dd>
                                                </>
                                            )}
                                            {item.current && (
                                                <>
                                                    <dt>{t("current")}</dt>
                                                    <dd>{item.current}</dd>
                                                </>
                                            )}
                                            {item.latest && !(skills && browse) && (
                                                <>
                                                    <dt>{t("latest")}</dt>
                                                    <dd>{item.latest}</dd>
                                                </>
                                            )}
                                        </dl>
                                        {(item.current || !registry) && <p>{item.detail}</p>}
                                        {registry && publicItem && (
                                            <RegistryInfo
                                                key={JSON.stringify([
                                                    registry,
                                                    item.name,
                                                    item.current,
                                                ])}
                                                manager={registry}
                                                name={item.name}
                                                version={item.current}
                                                lang={lang}
                                                following={following}
                                                toggle={toggle}
                                            />
                                        )}
                                        {skillId.startsWith("https://skills.sh/") && (
                                            <SkillInfo key={skillId} id={skillId} lang={lang} />
                                        )}
                                        {item.path && <pre>{item.path}</pre>}
                                        {store && (
                                            <StoreInfo key={item.id} id={item.id} lang={lang} />
                                        )}
                                    </>
                                )}
                            </>
                        )}
                    </div>
                </Side>
            )}
        </>
    );
}
