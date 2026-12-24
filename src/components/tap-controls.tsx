import { FolderTree, ListCollapse, Plus } from "lucide-react";
import { Dialog } from "radix-ui";
import * as React from "react";

import { labels } from "@/i18n";
import { tapName } from "@/tap-packages";

import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
export function TapControls({
    lang,
    locked,
    only,
    filter,
    grouped,
    group,
    run,
}: {
    lang: number;
    locked: boolean;
    only: boolean;
    filter: (value: boolean) => void;
    grouped: boolean;
    group: (value: boolean) => void;
    run: (command: string, arg: string) => void;
}) {
    const t = (key: keyof typeof labels) => labels[key][lang];
    const [text, change] = React.useState("");
    const name = tapName(text);
    const input = React.useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => change(e.currentTarget.value),
        [],
    );
    const toggle = React.useCallback(() => group(!grouped), [group, grouped]);
    const submit = React.useCallback(() => {
        if (name && !locked) {
            run("tap", name);
            change("");
        }
    }, [run, name, locked]);
    return (
        <>
            <label className="flex items-center gap-2">
                <Checkbox aria-label={t("installedOnly")} checked={only} onCheckedChange={filter} />
                {t("installedOnly")}
            </label>
            <Button
                size="icon"
                variant="ghost"
                title={t(grouped ? "collapseTaps" : "groupTaps")}
                onClick={toggle}
            >
                {grouped ? <ListCollapse /> : <FolderTree />}
            </Button>
            <Dialog.Root>
                <Dialog.Trigger asChild>
                    <Button disabled={locked} variant="outline">
                        <Plus />
                        {t("tap")}
                    </Button>
                </Dialog.Trigger>
                <Dialog.Portal>
                    <Dialog.Overlay className="veil" />
                    <Dialog.Content className="confirmation modal">
                        <Dialog.Title>{t("tap")}</Dialog.Title>
                        <Dialog.Description>
                            owner/repo · https://github.com/owner/homebrew-repo
                        </Dialog.Description>
                        <Input
                            value={text}
                            onChange={input}
                            aria-label={t("tap")}
                            placeholder="owner/repo"
                        />
                        {name && <pre>brew tap {name}</pre>}
                        <div className="flex justify-end gap-2">
                            <Dialog.Close asChild>
                                <Button variant="outline">{t("cancel")}</Button>
                            </Dialog.Close>
                            <Dialog.Close asChild>
                                <Button disabled={locked || !name} onClick={submit}>
                                    {t("tap")}
                                </Button>
                            </Dialog.Close>
                        </div>
                    </Dialog.Content>
                </Dialog.Portal>
            </Dialog.Root>
        </>
    );
}
