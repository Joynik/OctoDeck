import { invoke } from "@tauri-apps/api/core";
import { createContext, useEffect, useState } from "react";

import type { Package } from "./brew-package";

export const categories = [
    "category",
    "ai",
    "browsers",
    "communication",
    "productivity",
    "officeTools",
    "developerTools",
    "designGraphics",
    "audioMusic",
    "videoMedia",
    "games",
    "securityPrivacy",
    "financeCrypto",
    "cloudStorage",
    "scienceEducation",
    "menuBar",
    "utilities",
    "screensaverWallpaper",
    "fonts",
    "databases",
    "networking",
    "other",
] as const;
type Category = (typeof categories)[number];
type Metadata = Record<string, { groups: string[]; icon: string | null }>;
export const CatalogContext = createContext<Metadata>({});
export function useCatalogMetadata(enabled: boolean) {
    const [data, setData] = useState<Metadata>({});
    useEffect(() => {
        if (!enabled) {
            return undefined;
        }
        let active = true;
        const load = async (refresh: boolean) => {
            const result = await invoke<Metadata>("catalog_metadata", { refresh }).catch(
                () => null,
            );
            if (active && result) {
                setData(result);
            }
        };
        void load(false).then(() => (active ? load(true) : undefined));
        return () => {
            active = false;
        };
    }, [enabled]);
    return data;
}
type Entry = Pick<Package, "id" | "tap" | "cask" | "name" | "description">;
export function metadataFor(data: Metadata, p: Entry) {
    if (!p.cask) {
        return undefined;
    }
    const id =
        p.id.includes("/") || p.tap === "homebrew/cask" || !p.tap ? p.id : p.tap + "/" + p.id;
    return Object.hasOwn(data, id) ? data[id] : undefined;
}
function fallback(p: Entry): Category {
    const text = p.name + " " + p.description;
    if (
        /\b(ai|llm|machine learning|large language model|neural network|deep learning)\b/i.test(
            text,
        )
    ) {
        return "ai";
    }
    if (/\b(database|postgresql|mysql|sql|sqlite|redis)\b/i.test(text)) {
        return "databases";
    }
    if (/\b(networking|dns|ssh|http server|proxy|tcp|udp)\b/i.test(text)) {
        return "networking";
    }
    if (/browser|web surfing/i.test(text)) {
        return "browsers";
    }
    if (/audio|music|sound|midi/i.test(text)) {
        return "audioMusic";
    }
    if (/video|media|codec|movie/i.test(text)) {
        return "videoMedia";
    }
    if (/image|photo|graphics|drawing|design/i.test(text)) {
        return "designGraphics";
    }
    if (/vpn|password|encrypt|security|privacy/i.test(text)) {
        return "securityPrivacy";
    }
    if (/mail|chat|messag/i.test(text)) {
        return "communication";
    }
    if (/document|office|pdf|spreadsheet/i.test(text)) {
        return "officeTools";
    }
    if (/note|calendar|productivity|clipboard|task|writing/i.test(text)) {
        return "productivity";
    }
    if (
        /compiler|programming|language|library|database|developer|development|debug|git|code|sdk|terminal|build|framework|python|javascript|editor/i.test(
            text,
        )
    ) {
        return "developerTools";
    }
    if (/network|proxy|download|ssh|http|server|command.line|utility|tool/i.test(text)) {
        return "utilities";
    }
    return "other";
}
const indices = new Map<string, number>(categories.map((k, i) => [k, i]));
export function membership(data: Metadata, p: Entry) {
    const groups = metadataFor(data, p)?.groups ?? [];
    const found = groups.map((k) => indices.get(k) ?? 0).filter(Boolean);
    if (p.cask && /(^|\/)font-/.test(p.id)) {
        found.push(categories.indexOf("fonts"));
    }
    return found.length ? [...new Set(found)] : [categories.indexOf(fallback(p))];
}
