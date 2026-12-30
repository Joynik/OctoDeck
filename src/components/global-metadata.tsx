import { invoke } from "@tauri-apps/api/core";
import { Info } from "lucide-react";
import * as React from "react";
import { useEffect, useState } from "react";

import { formatSize } from "@/format-size";
import { type Entry, identity, keyFor } from "@/global-inventory";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";
import { canReinstall } from "@/package-set";

import { AnnotationEditor } from "./annotations";
import { type Locale, type Manager } from "./managers";
import { PackageReference } from "./package-reference";
import { RegistryInfo } from "./registry-info";
import { SkillInfo } from "./skill-info";
import { Button } from "./ui/button";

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
                        <dt>{labels.diskUsage[lang]}</dt>
                        <dd>{formatSize(info.fileSizeBytes, lang)}</dd>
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
export const GlobalMetadata = React.memo(function Metadata({
    manager,
    item,
    lang,
    browse,
    following,
    toggle,
}: Locale & {
    manager: Manager;
    item: Entry;
    browse: boolean;
    following: string[];
    toggle: (repository: string) => void;
}) {
    const t = (key: keyof typeof labels) => labels[key][lang];
    const bunx = manager === "bunx",
        npx = manager === "npx",
        uvx = manager === "uvx",
        store = manager === "mas",
        skills = manager === "skills",
        ollama = manager === "ollama";
    const registry =
        manager === "cargo"
            ? "cargo"
            : manager === "uv" || uvx || manager === "pip" || manager === "pipx"
              ? "uv"
              : bunx || npx || manager === "npm" || manager === "pnpm" || manager === "bun"
                ? "npm"
                : null;
    // The installer alone cannot prove that a package came from a public index.
    const lookup = JSON.stringify([manager, item.id, item.current, item.path, item.origin]);
    const [approved, allow] = useState("");
    const approve = React.useCallback(() => allow(lookup), [lookup]);
    const publicItem =
        approved === lookup ||
        (!item.current && browse) ||
        (manager === "cargo" && item.upgradable);
    const skillId = skills ? identity(manager, item) : "";
    return (
        <>
            {skills && item.summary && <p>{item.summary}</p>}
            {skills && item.path && !item.managed && <p className="muted">{t("localSkill")}</p>}
            {!store &&
                !(skills && !item.managed) &&
                item.current &&
                (item.held ||
                    item.protected ||
                    item.pinned ||
                    !item.managed ||
                    (!item.upgradable && manager !== "android" && manager !== "mise")) && (
                    <p className="muted">
                        {t(
                            item.held
                                ? "heldHint"
                                : item.protected
                                  ? "protectedHint"
                                  : item.pinned
                                    ? manager === "mise"
                                        ? "miseExactHint"
                                        : (npx && item.managed) || uvx
                                          ? "canUnpin"
                                          : "nativePin"
                                    : manager === "pip"
                                      ? "pipReadOnly"
                                      : "restrictedSource",
                        )}
                    </p>
                )}
            {(!skills || item.current || item.origin || (item.latest && !browse)) && (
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
                            <dt>{t(ollama ? "modelSize" : "current")}</dt>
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
            )}
            {item.detail &&
                item.detail !== item.name &&
                !item.protected &&
                (item.current || !registry) && <p>{item.detail}</p>}
            {registry && !publicItem && (
                <Button variant="outline" size="sm" onClick={approve}>
                    {t("lookupPublic")} ·{" "}
                    {registry === "uv" ? "PyPI" : registry === "cargo" ? "crates.io" : "npm"}
                </Button>
            )}
            {registry && publicItem && (
                <RegistryInfo
                    key={JSON.stringify([registry, item.name, item.current])}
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
            <AnnotationEditor id={keyFor(manager, item)} lang={lang} />{" "}
            <PackageReference
                lang={lang}
                manager={manager}
                id={identity(manager, item)}
                path={item.path}
                showCommand={!item.current || canReinstall(manager, item)}
            />
            {store && <StoreInfo key={item.id} id={item.id} lang={lang} />}
        </>
    );
});
