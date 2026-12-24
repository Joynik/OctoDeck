import {
    Download,
    Eye,
    KeyRound,
    KeySquare,
    Play,
    Plus,
    RefreshCw,
    RotateCw,
    Square,
    StepForward,
    Trash2,
    Upload,
} from "lucide-react";
import * as React from "react";
import { useCallback } from "react";

import { Button } from "@/components/ui/button";

export const commands: Record<string, string> = {
    cleanup: "brew cleanup",
    prune: "brew cleanup --prune=all",
    autoremove: "brew autoremove",
    doctor: "brew doctor",
    config: "brew config",
    update: "brew update",
};
export function Action({
    command,
    input = "",
    disabled = false,
    run,
    label,
}: {
    command: string;
    input?: string;
    disabled?: boolean;
    run: (cmd: string, arg: string) => void;
    label: string;
}) {
    const icons: Partial<Record<string, typeof Play>> = {
        export: Download,
        import: Upload,
        cleanup: Eye,
        prune: Eye,
        autoremove: Eye,
        doctor: Play,
        config: Play,
        update: RefreshCw,
        adopt: Eye,
        start: Play,
        stop: Square,
        restart: RotateCw,
        run: StepForward,
        untap: Trash2,
        tap: Plus,
        trust: KeyRound,
        untrust: KeySquare,
    };
    const Icon = icons[command];
    const onClick = useCallback(() => run(command, input), [command, input, run]);
    return (
        <Button
            variant={Icon ? "ghost" : "outline"}
            size={Icon ? "icon" : "sm"}
            className={Icon ? "action " + command : ""}
            aria-label={label}
            title={commands[command] ? label + " · " + commands[command] : label}
            disabled={disabled}
            onClick={onClick}
        >
            {Icon ? <Icon /> : label}
        </Button>
    );
}

export type ToolControls = {
    lang: number;
    locked: boolean;
    perform: React.ComponentProps<typeof Action>["run"];
};
