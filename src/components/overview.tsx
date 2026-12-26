import { invoke } from "@tauri-apps/api/core";
import { ChevronRight, ExternalLink, Network, PackageOpen } from "lucide-react";
import * as React from "react";

import { installedVersion, key, type Package } from "@/brew-package";
import { LocalInfo } from "@/components/media";
import { Button } from "@/components/ui/button";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";
import { relations } from "@/package-status";

import { AnnotationEditor } from "./annotations";
import { GitHubStats } from "./github";
import { Impact } from "./impact";
import { PackageReference, Reference } from "./package-reference";

export function Overview({
    item,
    installed,
    lang,
    lastCheck,
    visit,
}: {
    item: Package;
    installed: Package[];
    lang: number;
    lastCheck: number;
    visit: React.MouseEventHandler<HTMLButtonElement>;
}) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const [failed, fail] = React.useState(false);
    useIssue(t("website"), failed ? item.name + " · " + t("retry") : "");
    const open = React.useCallback(() => {
        fail(false);
        void invoke("open_website", { address: item.homepage }).catch(() => fail(true));
    }, [item.homepage]);
    const actual = installedVersion(item);
    const location = item.current && (item.location || item.path);
    const { direct, reverse } = React.useMemo(() => relations(item, installed), [item, installed]);
    return (
        <>
            <dl className="facts">
                {item.lifecycle && (
                    <>
                        <dt>{t("problems")}</dt>
                        <dd>
                            {t(item.lifecycle)} {item.reason}
                        </dd>
                    </>
                )}
                {(item.dependency || item.requested) && (
                    <>
                        <dt>{t("installMode")}</dt>
                        <dd>{t(item.dependency ? "dependency" : "explicitInstall")}</dd>
                    </>
                )}
                {item.current && (
                    <>
                        <dt>{t(item.app_version ? "bundleVersion" : "current")}</dt>
                        <dd>{actual}</dd>
                        {actual !== item.current && (
                            <>
                                <dt>Homebrew</dt>
                                <dd>{item.current}</dd>
                            </>
                        )}
                        {item.app_version?.build && item.app_version.build !== actual && (
                            <>
                                <dt>{t("appBuild")}</dt>
                                <dd className="break-all">{item.app_version.build}</dd>
                            </>
                        )}
                    </>
                )}
                {item.current && item.path && (
                    <LocalInfo
                        showVersion={!item.app_version}
                        id={item.id}
                        lang={lang}
                        key={item.current + lastCheck}
                    />
                )}
                <dt>{t("name")}</dt>
                <dd>{item.id}</dd>
                <dt>{t("taps")}</dt>
                <dd>{item.tap}</dd>
                {item.cask && item.host && (
                    <>
                        <dt>{t("downloadSource")}</dt>
                        <dd>{item.host}</dd>
                    </>
                )}
                {item.homepage && (
                    <>
                        <dt>{t("website")}</dt>
                        <dd>
                            {/^https?:\/\//iu.test(item.homepage) ? (
                                <Button
                                    className="website"
                                    variant="link"
                                    aria-label={item.homepage}
                                    onClick={open}
                                >
                                    <span>{item.homepage.replace(/^https?:\/\//iu, "")}</span>
                                    <ExternalLink />
                                </Button>
                            ) : (
                                item.homepage
                            )}
                        </dd>
                    </>
                )}
            </dl>
            {item.repository && (
                <GitHubStats key={item.repository} name={item.repository} lang={lang} />
            )}
            <AnnotationEditor id={"brew:" + key(item)} lang={lang} />
            <PackageReference
                manager="brew"
                lang={lang}
                id={item.id}
                cask={item.cask}
                path={location}
            />
            {location && item.binary && (
                <Reference lang={lang} text={item.binary} title={t("binaryFolder")} />
            )}
            {(!item.current || item.outdated) && (
                <Impact key={item.id} item={item} installed={installed} lang={lang} />
            )}
            {item.auto_updates && <p>{t("pinScope")}</p>}
            {item.pinned && <p>{t("pinnedHelp")}</p>}
            {item.dependency && <small>{t("dependency")}</small>}
            {(
                [
                    ["dependents", reverse, Network],
                    ["dependencies", direct, PackageOpen],
                ] as const
            ).map(
                ([label, rows, Icon]) =>
                    rows.length > 0 && (
                        <div className="relation" key={label}>
                            <h3>
                                <Icon />
                                {t(label)}
                                <small>{rows.length}</small>
                            </h3>
                            {rows.map(({ id, cask, target, depth }) =>
                                target ? (
                                    <Button
                                        key={String(cask) + id}
                                        variant="ghost"
                                        data-id={String(cask) + ":" + id}
                                        onClick={visit}
                                    >
                                        <span>
                                            {depth > 1 ? "↳ " + depth + " · " : ""}
                                            {target.name}
                                        </span>
                                        <small>{cask ? "Cask" : "Formula"}</small>
                                        <ChevronRight />
                                    </Button>
                                ) : (
                                    <div key={String(cask) + id}>
                                        {id} · {cask ? "Cask" : "Formula"}
                                    </div>
                                ),
                            )}
                        </div>
                    ),
            )}
        </>
    );
}
