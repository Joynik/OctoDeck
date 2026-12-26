// Share concurrent reads. Only a response from the latest generation may update a snapshot.
export class InventoryCache<T> {
    private snapshots = new Map<string, T>();
    private listeners = new Set<() => void>();
    private revision = 0;
    version = () => this.revision;
    subscribe = (fn: () => void) => {
        this.listeners.add(fn);
        return () => {
            this.listeners.delete(fn);
        };
    };
    private changed() {
        this.revision++;
        for (const fn of this.listeners) {
            fn();
        }
    }
    constructor(private readonly limit = 64) {}
    private pending = new Map<string, Promise<T>>();
    get(key: string) {
        return this.snapshots.get(key);
    }
    prune(missing: (key: string) => boolean) {
        for (const key of this.pending.keys()) {
            if (missing(key)) {
                this.pending.delete(key);
            }
        }
        const previous = this.snapshots.size;
        for (const key of this.snapshots.keys()) {
            if (missing(key)) {
                this.snapshots.delete(key);
            }
        }
        if (previous !== this.snapshots.size) {
            this.changed();
        }
    }
    invalidate(key: string) {
        this.pending.delete(key);
        if (this.snapshots.delete(key)) {
            this.changed();
        }
    }
    read(key: string, load: () => Promise<T>, remember: boolean | ((value: T) => boolean) = true) {
        const existing = this.pending.get(key);
        if (existing) {
            return existing;
        }
        const request = load()
            .then((value) => {
                if (
                    (typeof remember === "function" ? remember(value) : remember) &&
                    this.pending.get(key) === request
                ) {
                    this.snapshots.delete(key);
                    this.snapshots.set(key, value);
                    if (this.snapshots.size > this.limit) {
                        const oldest = this.snapshots.keys().next().value;
                        if (oldest !== undefined) {
                            this.snapshots.delete(oldest);
                        }
                    }
                    this.changed();
                }
                return value;
            })
            .finally(() => {
                if (this.pending.get(key) === request) {
                    this.pending.delete(key);
                }
            });
        this.pending.set(key, request);
        return request;
    }
}
