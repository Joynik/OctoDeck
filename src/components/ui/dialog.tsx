import { Dialog } from "radix-ui";
import * as React from "react";

import { labels } from "@/i18n";

import { Button } from "./button";
import { Checkbox } from "./checkbox";

export function DialogSurface({
    children,
    variant,
    returnFocus,
}: {
    children: React.ReactNode;
    variant?: "versions" | "review";
    returnFocus?: HTMLElement;
}) {
    const restore = React.useCallback(
        (event: Event) => {
            if (returnFocus?.isConnected && !returnFocus.matches(":disabled")) {
                event.preventDefault();
                returnFocus.focus({ preventScroll: true });
            }
        },
        [returnFocus],
    );
    return (
        <Dialog.Portal>
            <Dialog.Overlay className="veil" />
            <Dialog.Content
                className={
                    "confirmation modal" +
                    (variant === "versions"
                        ? " version-dialog"
                        : variant === "review"
                          ? " review-dialog"
                          : "")
                }
                onCloseAutoFocus={restore}
            >
                {children}
            </Dialog.Content>
        </Dialog.Portal>
    );
}

export function ReviewDialog({
    lang,
    title,
    description,
    children,
    trigger,
    cancel,
    confirm,
    action,
    disabled,
    onConsent,
    agreed,
}: {
    lang: number;
    title: string;
    description: string;
    children: React.ReactNode;
    trigger?: HTMLElement;
    cancel: () => void;
    confirm?: () => void;
    action?: string;
    disabled?: boolean;
    onConsent?: () => void;
    agreed?: boolean;
}) {
    return (
        <Dialog.Root open onOpenChange={cancel}>
            <DialogSurface variant="review" returnFocus={trigger}>
                <Dialog.Title>{title}</Dialog.Title>
                <Dialog.Description>{description}</Dialog.Description>
                <div className="review-body">{children}</div>
                <div className="review-footer">
                    {onConsent && (
                        <>
                            <label className="review-consent">
                                <Checkbox checked={agreed} onClick={onConsent} />
                                {labels.acceptMajor[lang]}
                            </label>
                            <small>{labels.migrationHint[lang]}</small>
                        </>
                    )}
                    <div className="action-end">
                        <Button variant="outline" onClick={cancel}>
                            {labels[confirm ? "cancel" : "back"][lang]}
                        </Button>
                        {confirm && (
                            <Button disabled={disabled} onClick={confirm}>
                                {action ?? labels.confirm[lang]}
                            </Button>
                        )}
                    </div>
                </div>
            </DialogSurface>
        </Dialog.Root>
    );
}
