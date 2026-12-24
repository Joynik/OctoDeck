// Share concurrent reads. Only a response from the latest generation may update a snapshot.
export class InventoryCache<T> {
    private snapshots = new Map<string, T>();
    private pending = new Map<string, Promise<T>>();
    get(key: string) {
        return this.snapshots.get(key);
    }
    invalidate(key: string) {
        this.pending.delete(key);
        this.snapshots.delete(key);
    }
    read(key: string, load: () => Promise<T>, remember = true) {
        const existing = this.pending.get(key);
        if (existing) {
            return existing;
        }
        const request = load()
            .then((value) => {
                if (remember && this.pending.get(key) === request) {
                    this.snapshots.set(key, value);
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
