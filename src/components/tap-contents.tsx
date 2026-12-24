import { Check, ChevronRight, GitFork } from "lucide-react";
import * as React from "react";
import { useCallback, useState } from "react";

import type { Package, Tap } from "@/brew-package";
import { labels } from "@/i18n";
import { tapPackages } from "@/tap-packages";

import { RowIcon } from "./media";
import { Button } from "./ui/button";
export function TapContents({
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
