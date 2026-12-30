import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { parseTrust } from "./brew-data";
import { key, type Package, type Tap } from "./brew-package";
import { diagnostic } from "./diagnostics";
import { monitor } from "./health";
import { InventoryCache } from "./inventory-cache";
import { trustTarget } from "./notifications";
import { save, saved } from "./preferences";
import { applyCaskRules } from "./update-policy";
const brewReads = new InventoryCache<[Package[], string, Tap[] | null]>();

type Busy = "loading" | "updating" | null;
export function useBrewInventory({
    snapshot,
    brewEnabled,
    needsCatalog,
    queuedBrew,
    baseBusy,
    setBusy,
    clearPicked,
}: {
    snapshot: { time: number; rows: Package[] };
    brewEnabled: boolean;
    needsCatalog: boolean;
    queuedBrew: boolean;
    baseBusy: Busy;
    setBusy: (value: Busy) => void;
    clearPicked: () => void;
}) {
    const [lastCheck, checkTime] = useState(snapshot.time);
    const [stale, markStale] = useState(true);
    const [rawPackages, setPackages] = useState<Package[]>(snapshot.rows);
    const [releaseOnly, setReleaseOnly] = useState(() => new Set(saved("caskReleaseOnly")));
    const packages = useMemo(
        () => applyCaskRules(rawPackages, releaseOnly),
        [rawPackages, releaseOnly],
    );
    const toggleReleaseOnly = useCallback(
        (p: Package) => {
            const next = new Set(releaseOnly);
            const id = key(p);
            if (!next.delete(id)) {
                next.add(id);
            }
            setReleaseOnly(next);
            save("caskReleaseOnly", [...next]);
        },
        [releaseOnly],
    );
    const [tapRows, setTapRows] = useState<Tap[] | null>(null);
    const [catalog, setCatalog] = useState(false);
    const [error, setError] = useState("");
    const [warning, warn] = useState("");

    const awaitingCatalog = needsCatalog && !catalog;
    const brewOccupied = !!baseBusy || queuedBrew;
    const request = useCallback(
        (includeCatalog: boolean, reuse = false) =>
            brewReads
                .read(
                    JSON.stringify([includeCatalog, reuse]),
                    async () => {
                        const complete = monitor("brew");
                        try {
                            const data = await invoke<[Package[], string, Tap[] | null]>("load", {
                                catalog: includeCatalog,
                                reuse,
                            });
                            complete();
                            return data;
                        } catch (e) {
                            complete(String(e));
                            throw e;
                        }
                    },
                    false,
                )
                .then(([rows, notice, repositories]) => {
                    setTapRows(repositories ?? null);
                    const time = Date.now();

                    if (!reuse) {
                        checkTime(time);
                    }
                    markStale(false);
                    setPackages(rows);
                    warn((previous) =>
                        reuse ? [previous, notice].filter(Boolean).join("\n") : notice,
                    );
                    return setCatalog(includeCatalog);
                })
                .catch((e: unknown) => {
                    diagnostic("loadError", Number(includeCatalog), Number(reuse));
                    setError(String(e) || "error");
                    setCatalog(false);
                    markStale(true);
                })
                .finally(() => setBusy(null)),
        [setBusy],
    );
    useEffect(() => {
        if (brewEnabled) {
            void request(false);
        }
    }, [request, brewEnabled]);
    const previewCatalog = useRef(false);
    const load = useCallback(
        (withCatalog: boolean, failure = "") => {
            clearPicked();
            setBusy("loading");
            setError(failure);
            warn("");
            const include = withCatalog || previewCatalog.current;
            previewCatalog.current = false;
            return request(include);
        },
        [request, clearPicked, setBusy],
    );
    const changeRoot = useCallback(() => {
        markStale(true);
        setPackages([]);
        setTapRows(null);
        if (brewEnabled) {
            void load(catalog);
        }
    }, [brewEnabled, catalog, load]);
    // Let the user browse and queue another package while a write holds the Homebrew store.
    useEffect(() => {
        if (!queuedBrew || baseBusy || !awaitingCatalog || stale) {
            return undefined;
        }
        let active = true;
        void brewReads
            .read("preview", () => invoke("load", { catalog: true, preview: true }), false)
            .then(([available]) => {
                if (active) {
                    previewCatalog.current = true;
                    setPackages((previous) => {
                        const local = new Map(
                            previous.filter((p) => p.current).map((p) => [key(p), p]),
                        );
                        for (const p of available) {
                            if (!local.has(key(p))) {
                                local.set(key(p), p);
                            }
                        }
                        return [...local.values()].toSorted((a, b) => a.name.localeCompare(b.name));
                    });
                    setCatalog(true);
                }
                return undefined;
            })
            .catch((e: unknown) => active && setError(String(e)));
        return () => {
            active = false;
        };
    }, [queuedBrew, baseBusy, awaitingCatalog, stale]);
    useEffect(() => {
        if (!brewEnabled || !awaitingCatalog || brewOccupied || (stale && error)) {
            return undefined;
        }
        const timer = window.setTimeout(() => {
            if (!stale && Date.now() - lastCheck < 60000) {
                setBusy("loading");
                void request(true, true);
            } else {
                void load(true);
            }
        }, 0);
        return () => window.clearTimeout(timer);
    }, [
        brewEnabled,
        awaitingCatalog,
        brewOccupied,
        error,
        stale,
        lastCheck,
        request,
        load,
        setBusy,
    ]);
    const applyTrust = useCallback(
        (result: string) => {
            const { tap, added, message: resultText } = parseTrust(result);
            setTapRows((entries) => entries?.map((r) => (r.name === tap.name ? tap : r)) ?? null);
            if (catalog) {
                setPackages((entries) =>
                    entries
                        .filter((p) => p.tap !== tap.name || p.current)
                        .concat(added)
                        .toSorted((a, b) => a.name.localeCompare(b.name)),
                );
            }
            if (tap.trusted) {
                warn((text) =>
                    text
                        .split("\n")
                        .filter(
                            (line) => trustTarget(line.replace(/^Warning:\s*/iu, "")) !== tap.name,
                        )
                        .join("\n"),
                );
                setError((text) =>
                    trustTarget(text.replace(/^Error:\s*/iu, "")) === tap.name ? "" : text,
                );
            }
            return resultText;
        },
        [catalog, setError, setPackages, setTapRows, warn],
    );
    return {
        changeRoot,
        lastCheck,
        stale,
        packages,
        releaseOnly,
        toggleReleaseOnly,
        applyTrust,
        tapRows,
        setTapRows,
        catalog,
        awaitingCatalog,
        error,
        setError,
        warning,
        load,
    };
}
