import { key, type Package } from "./brew-package";
export function problem(item: Package) {
    return item.lifecycle ?? undefined;
}
export function installationMatches(item: Package, mode: number) {
    switch (mode) {
        case 1:
            return !item.dependency;
        case 2:
            return item.requested === true;
        case 3:
            return item.dependency;
        default:
            return true;
    }
}

type Link = { id: string; cask: boolean; depth: number; target?: Package };
type DependencyIndex = { index: Map<string, Package>; reverse: Map<string, Package[]> };
const graphs = new WeakMap<Package[], DependencyIndex>();
export function dependencyIndex(installed: Package[]) {
    const existing = graphs.get(installed);
    if (existing) {
        return existing;
    }
    const index = new Map(installed.map((p) => [key(p), p]));
    const reverse = new Map<string, Package[]>();
    for (const p of installed) {
        for (const [id, cask] of p.dependencies) {
            const target = String(cask) + ":" + id;
            const linked = reverse.get(target) ?? [];
            linked.push(p);
            reverse.set(target, linked);
        }
    }
    const graph = { index, reverse };
    graphs.set(installed, graph);
    return graph;
}
export function relations(item: Package, installed: Package[]) {
    const { index, reverse } = dependencyIndex(installed);
    function walk(backward: boolean) {
        const seen = new Set([key(item)]);
        const links: Link[] = [];
        function add(id: string, cask: boolean, depth: number) {
            const identity = String(cask) + ":" + id;
            if (!seen.has(identity)) {
                seen.add(identity);
                links.push({ id, cask, depth, target: index.get(identity) });
            }
        }
        function children(p: Package, depth: number) {
            if (backward) {
                for (const parent of reverse.get(key(p)) ?? []) {
                    add(parent.id, parent.cask, depth);
                }
            } else {
                for (const [id, cask] of p.dependencies) {
                    add(id, cask, depth);
                }
            }
        }
        children(item, 1);
        for (const row of links) {
            if (row.target) {
                children(row.target, row.depth + 1);
            }
        }
        return links;
    }
    return { direct: walk(false), reverse: walk(true) };
}
