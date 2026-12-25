import { invoke } from "@tauri-apps/api/core";
import { BellMinus, BellPlus, Newspaper, RefreshCw } from "lucide-react";
import * as React from "react";
import { useCallback, useEffect, useState } from "react";

import type { Package } from "@/brew-package";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { labels } from "@/i18n";
import { useIssue } from "@/issues";

import { Library } from "./library";
import { type Manager, managers } from "./managers";
import { RowIcon } from "./media";
import { Side, type SideProps } from "./side";

type Release = { date: string; tag: string; body: string };
type Props = { lang: number; following: string[]; toggle: (repo: string) => void };
const pending = new Map<string, Promise<Release[]>>();
function releases(repo: string) {
    let task = pending.get(repo);
    if (!task) {
        task = invoke<Release[]>("release_notes", { repository: repo }).finally(() =>
            pending.delete(repo),
        );
        pending.set(repo, task);
    }
    return task;
}
function Follow({ lang, following, toggle, repository }: { repository: string } & Props) {
    const active = following.includes(repository);
    const flip = useCallback(() => toggle(repository), [toggle, repository]);
    return (
        <Button variant="outline" size="sm" aria-pressed={active} onClick={flip}>
            {active ? <BellMinus /> : <BellPlus />}
            {labels[active ? "unsubscribe" : "subscribe"][lang]}
        </Button>
    );
}

export function ReleaseNotes({
    repository,
    version,
    ...props
}: { repository: string; version: string } & Props) {
    const [list, show] = useState<Release[] | null>();
    useEffect(() => {
        let active = true;
        void releases(repository)
            .then((data) => active && show(data))
            .catch(() => active && show(null));
        return () => {
            active = false;
        };
    }, [repository]);
    const match = list?.find((r) => r.tag.replace(/^v/u, "") === version.split(",")[0]);
    const release = match ?? list?.[0];
    const { lang } = props;
    useIssue("GitHub · " + repository, list === null ? labels.offlineFeed[lang] : "");
    return (
        <>
            <h3>{repository}</h3>
            <Follow repository={repository} {...props} />
            {release ? (
                <>
                    {!match && version && <p>{labels.otherRelease[lang]}</p>}
                    <h3>
                        {release.tag} · {release.date.slice(0, 10)}
                    </h3>
                    <p className="notes">{release.body}</p>
                </>
            ) : list === null ? null : (
                <p>{labels[list === undefined ? "loading" : "noNotes"][lang]}</p>
            )}
        </>
    );
}

export function News({
    python,
    packages,
    drag,
    reveal,
    side,
    ...props
}: Props & SideProps & { python?: string; packages: Package[] }) {
    const { lang } = props;
    const watches = React.useMemo(
        () => props.following.filter((k) => !k.startsWith("@") && k.includes(":")),
        [props.following],
    );
    const following = props.following.filter((k) => k.startsWith("@") || !k.includes(":"));
    const [selected, select] = useState("");
    const current = following.includes(selected) ? selected : following[0];
    const [epoch, refresh] = useState(0);
    const reload = useCallback(() => refresh((n) => n + 1), []);
    const choose = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => {
            select(e.currentTarget.value);
            reveal();
        },
        [reveal],
    );
    const [result, update] = useState<{ repo: string; epoch: number; data: Release[] | null }>();
    useEffect(() => {
        if (!current) {
            return undefined;
        }
        let active = true;
        void releases(current.slice(current.indexOf(":") + 1))
            .then((data) => active && update({ repo: current, epoch, data }))
            .catch(() => active && update({ repo: current, epoch, data: null }));
        return () => {
            active = false;
        };
    }, [current, epoch]);
    const data =
        result && result.repo === current && result.epoch === epoch ? result.data : undefined;
    useIssue("GitHub · " + current, data === null ? labels.offlineFeed[lang] : "");
    const source = (repo: string) =>
        packages.find((p) => p.repository === repo || p.homepage === "https://github.com/" + repo);
    return (
        <>
            <section className="news">
                <PageHeader title={labels.news[lang]} count={props.following.length}>
                    <Button
                        size="icon"
                        variant="ghost"
                        title={labels.refresh[lang]}
                        aria-label={labels.refresh[lang]}
                        disabled={!current || data === undefined}
                        onClick={reload}
                    >
                        <RefreshCw />
                    </Button>
                </PageHeader>
                <Library
                    python={python}
                    packages={packages}
                    lang={lang}
                    watch={watches}
                    remove={props.toggle}
                />
                {!props.following.length && (
                    <p>
                        <Newspaper />
                        {labels.newsHint[lang]}
                    </p>
                )}
                {following.map((repo) => {
                    const item = source(repo);
                    const m = repo.slice(1, repo.indexOf(":")) as Manager;
                    const display = repo.slice(repo.indexOf(":") + 1);
                    return (
                        <Button
                            className="data-row"
                            key={repo}
                            value={repo}
                            onClick={choose}
                            variant="ghost"
                            aria-pressed={repo === current}
                        >
                            {item ? (
                                <RowIcon item={item} />
                            ) : (
                                <span className="symbol">
                                    <Newspaper />
                                </span>
                            )}
                            <span className="row-copy">
                                <b>{item?.name ?? repo.split("/")[1]}</b>
                                <small>
                                    {item
                                        ? "Homebrew"
                                        : repo.startsWith("@") && Object.hasOwn(managers, m)
                                          ? managers[m][0]
                                          : "GitHub"}{" "}
                                    · {display}
                                </small>
                            </span>
                            {item && (
                                <span className={item.cask ? "tag cask" : "tag"}>
                                    {item.cask ? "Cask" : "Formula"}
                                </span>
                            )}
                        </Button>
                    );
                })}
            </section>
            {side && (
                <Side drag={drag} label={labels.release[lang]}>
                    <div className="news-reader" key={current}>
                        {current ? (
                            <>
                                <h2>{source(current)?.name ?? current.split("/")[1]}</h2>
                                <p>{current.slice(current.indexOf(":") + 1)}</p>
                                <Follow repository={current} {...props} />
                                {data?.length ? (
                                    data.map((r, i) => (
                                        <details open={i === 0} key={r.tag}>
                                            <summary>
                                                <b>{r.tag}</b> <time>{r.date.slice(0, 10)}</time>
                                            </summary>
                                            <p className="notes">{r.body}</p>
                                        </details>
                                    ))
                                ) : data === null ? null : (
                                    <p>
                                        {labels[data === undefined ? "loading" : "noNotes"][lang]}
                                    </p>
                                )}
                            </>
                        ) : (
                            <h2>{labels.following[lang]}</h2>
                        )}
                    </div>
                </Side>
            )}
        </>
    );
}
