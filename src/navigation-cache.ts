// Keep recent per-view drafts without retaining every interpreter ever visited.
export class NavigationCache<T> extends Map<string, T> {
    prune(missing: (key: string) => boolean) {
        for (const key of this.keys()) {
            if (missing(key)) {
                this.delete(key);
            }
        }
    }
    override set(key: string, value: T) {
        this.delete(key);
        if (this.size >= 96) {
            const oldest = this.keys().next().value;
            if (oldest !== undefined) {
                this.delete(oldest);
            }
        }
        return super.set(key, value);
    }
}

export const positions = new NavigationCache<{ filter: string; top: number }>();
export const pages = new NavigationCache<{
    query: string;
    focus: string;
    catalog?: import("./global-inventory").Entry[];
}>();

// Inventory, health and navigation share the [manager, interpreter, ...] key prefix.
export function missingPython(previous: string[], paths: string[]) {
    const available = new Set(paths);
    const removed = new Set(previous.filter((path) => !available.has(path)));
    return (key: string) => {
        if (!key.startsWith('["pip",')) {
            return false;
        }
        const [, path] = JSON.parse(key);
        return removed.has(path);
    };
}
