export type Package = {
    host?: string | null;
    repository?: string | null;
    binary?: string | null;
    service?: boolean | null;
    download_size?: number | null;
    installed_size?: number | null;
    location?: string | null;
    homepage?: string;
    tap: string;
    dependency: boolean;
    requested?: boolean | null;
    lifecycle?: "disabled" | "deprecated" | "unlisted" | null;
    reason?: string | null;
    path: string | null;
    name: string;
    id: string;
    cask: boolean;
    current: string;
    latest: string;
    pinned: boolean;
    app_version?: { version: string; build: string };
    possible_update?: boolean;
    ignoredBuildUpdate?: boolean;
    auto_updates?: boolean;
    linked?: boolean;
    outdated: boolean;
    description: string;
    dependencies: [string, boolean][];
};
export const installedVersion = (p: Package) =>
    p.app_version?.version || p.app_version?.build || p.current;
export const key = (p: Package) => String(p.cask) + ":" + p.id;
export const feedToken = (p: Package) =>
    p.id.startsWith(p.tap + "/") ? p.id.slice(p.tap.length + 1) : p.id;
export const feedKey = (p: Package) => String(p.cask) + ":" + feedToken(p);
export type Tap = {
    formulaNames?: string[] | null;
    caskNames?: string[] | null;
    name: string;
    trusted?: boolean | null;
    official: boolean;
    formulae: number;
    casks: number;
};
