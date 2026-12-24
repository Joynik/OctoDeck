import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

import { type Package } from "./brew-package";

export function usePackageDetails(
    row: Package | undefined,
    visible: boolean,
    brewOccupied: boolean,
) {
    const [extra, setExtra] = useState<{ row: Package; details?: Package }>();
    const needsInfo = visible && !!row && !row.current && !row.latest;
    useEffect(() => {
        if (!needsInfo || brewOccupied) {
            return undefined;
        }
        let active = true;
        const timer = setTimeout(() => {
            void invoke<Package>("details", { id: row.id, cask: row.cask })
                .then((details) => active && setExtra({ row, details }))
                .catch(() => active && setExtra({ row }));
        }, 240);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [needsInfo, brewOccupied, row]);
    const item = extra?.row === row ? (extra?.details ?? row) : row;
    const infoLoading = needsInfo && extra?.row !== row;
    const infoFailed = needsInfo && extra?.row === row && !extra?.details;

    return { item, infoLoading, infoFailed };
}
