export type Package = {
    host?: string | null;
    repository?: string | null;
    location?: string | null;
    homepage?: string;
    tap: string;
    dependency: boolean;
    path: string | null;
    name: string;
    id: string;
    cask: boolean;
    current: string;
    latest: string;
    pinned: boolean;
    linked?: boolean;
    outdated: boolean;
    description: string;
    dependencies: [string, boolean][];
};
export const key = (p: Package) => String(p.cask) + ":" + p.id;
export type Tap = {
    formulaNames?: string[] | null;
    caskNames?: string[] | null;
    name: string;
    trusted?: boolean | null;
    official: boolean;
    formulae: number;
    casks: number;
};
