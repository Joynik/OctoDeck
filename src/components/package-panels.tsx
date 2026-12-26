import * as React from "react";
import { useCallback } from "react";

import { Overview } from "@/components/overview";
import { Button } from "@/components/ui/button";
import { labels } from "@/i18n";

import { ToggleGroup } from "./choice";

const Protection = React.lazy(async () => ({
    default: (await import("./protection")).Protection,
}));
const ReleaseNotes = React.lazy(async () => ({
    default: (await import("./news")).ReleaseNotes,
}));

type Props = React.ComponentProps<typeof Overview> & {
    panel: number;
    openPanel: (panel: number) => void;
    following: string[];
    toggleFollow: (repo: string) => void;
};
export const PackagePanels = React.memo(function Panels({
    item,
    installed,
    lang,
    lastCheck,
    visit,
    panel,
    openPanel,
    following,
    toggleFollow,
}: Props) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    const switchPanel = useCallback(
        (e: React.MouseEvent<HTMLButtonElement>) => openPanel(+e.currentTarget.value),
        [openPanel],
    );
    const repository =
        item.repository ??
        item.homepage?.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/?$/i)?.[1];
    const panelIndex =
        panel === 3 && !repository ? 0 : panel === 2 && (!item.path || !item.current) ? 0 : panel;
    return (
        <>
            {((item.current && item.path) || repository) && (
                <ToggleGroup label={t("details")}>
                    {(["overview", "security", "release"] as const).map((k) => {
                        const i = k === "overview" ? 0 : k === "release" ? 3 : 2;
                        if (
                            (k === "security" && (!item.current || !item.path)) ||
                            (k === "release" && !repository)
                        ) {
                            return null;
                        }
                        return (
                            <Button
                                key={k}
                                variant="ghost"
                                value={i}
                                onClick={switchPanel}
                                aria-pressed={panelIndex === i}
                            >
                                {t(k)}
                            </Button>
                        );
                    })}
                </ToggleGroup>
            )}
            <div className="reveal" key={panelIndex}>
                {panelIndex === 0 ? (
                    <Overview
                        item={item}
                        installed={installed}
                        lang={lang}
                        lastCheck={lastCheck}
                        visit={visit}
                    />
                ) : panelIndex === 3 && repository ? (
                    <React.Suspense fallback={t("loading")}>
                        <ReleaseNotes
                            key={repository}
                            repository={repository}
                            lang={lang}
                            version={item.latest}
                            following={following}
                            toggle={toggleFollow}
                        />
                    </React.Suspense>
                ) : (
                    <React.Suspense fallback={t("loading")}>
                        <Protection
                            key={item.id + lastCheck}
                            path={item.path}
                            id={item.id}
                            lang={lang}
                        />
                    </React.Suspense>
                )}
            </div>
        </>
    );
});
