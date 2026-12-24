import {
    Box,
    BrainCircuit,
    ChevronRight,
    Clapperboard,
    Cloud,
    CodeXml,
    Database,
    Files,
    Gamepad2,
    Globe,
    GraduationCap,
    Headphones,
    LayoutGrid,
    ListChecks,
    MessagesSquare,
    Network,
    Palette,
    PanelTop,
    Shapes,
    ShieldCheck,
    Type,
    Wallet,
    Wallpaper,
    Wrench,
} from "lucide-react";
import * as React from "react";

import { categories } from "@/catalog";
import { labels } from "@/i18n";

import { CatalogShelves } from "./catalog-shelves";
import { Button } from "./ui/button";
const categoryIcons = {
    category: LayoutGrid,
    ai: BrainCircuit,
    browsers: Globe,
    communication: MessagesSquare,
    productivity: ListChecks,
    officeTools: Files,
    developerTools: CodeXml,
    designGraphics: Palette,
    audioMusic: Headphones,
    videoMedia: Clapperboard,
    games: Gamepad2,
    securityPrivacy: ShieldCheck,
    financeCrypto: Wallet,
    cloudStorage: Cloud,
    scienceEducation: GraduationCap,
    menuBar: PanelTop,
    utilities: Wrench,
    screensaverWallpaper: Wallpaper,
    fonts: Type,
    databases: Database,
    networking: Network,
    other: Shapes,
} satisfies Record<(typeof categories)[number], typeof Box>;
export default function CategoryGrid({
    lang,
    kind,
    tab,
    totals,
    visit,
    hidden,
    chooseCategory,
}: {
    lang: number;
    kind: number;
    tab: number;
    totals: number[];
    visit: React.MouseEventHandler<HTMLButtonElement>;
    hidden: string[];
    chooseCategory: React.MouseEventHandler<HTMLButtonElement>;
}) {
    const t = (k: keyof typeof labels) => labels[k][lang];
    return (
        <>
            {tab === 11 && <CatalogShelves lang={lang} kind={kind} visit={visit} hidden={hidden} />}
            <div className="categories">
                {categories.slice(1).map((k, i) => {
                    const Icon = categoryIcons[k];
                    if (!totals[i + 1] && (kind === 1 || tab === 10)) {
                        return null;
                    }
                    return (
                        <Button variant="outline" key={k} value={i + 1} onClick={chooseCategory}>
                            <span className="category-symbol">
                                <Icon />
                            </span>
                            <b>{t(k)}</b>
                            <ChevronRight />
                            <small>{totals[i + 1]}</small>
                        </Button>
                    );
                })}
            </div>
        </>
    );
}
