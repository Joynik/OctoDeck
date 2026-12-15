import type { LucideIcon } from "lucide-react";
import { DropdownMenu as Menu } from "radix-ui";
import * as React from "react";

import { Button } from "./button";

export function DropdownMenu({
    label,
    children,
    icon: Icon,
    tone,
}: {
    label: string;
    children: React.ReactNode;
    icon: LucideIcon;
    tone?: "danger" | "caution" | "upgrade";
}) {
    return (
        <Menu.Root>
            <Menu.Trigger asChild>
                <Button variant="ghost" size="icon" aria-label={label} title={label}>
                    <Icon className={tone} />
                </Button>
            </Menu.Trigger>
            <Menu.Portal>
                <Menu.Content className="popup" align="end" collisionPadding={10} sideOffset={5}>
                    {children}
                </Menu.Content>
            </Menu.Portal>
        </Menu.Root>
    );
}
export const DropdownMenuGroup = Menu.Group;
export const DropdownMenuItem = Menu.Item;
export const DropdownMenuLabel = Menu.Label;
