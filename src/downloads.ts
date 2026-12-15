export function downloads(days: Record<string, number>) {
    const dates = Object.keys(days).toSorted();
    const last = dates.at(-1);
    if (!last) {
        return undefined;
    }
    const end = Date.parse(last);
    if (!Number.isFinite(end)) {
        return undefined;
    }
    const samples: number[] = [];
    for (let i = 0; i < 84; i++) {
        const date = new Date(end - 86400000 * i).toISOString().slice(0, 10);
        if (!Object.hasOwn(days, date)) {
            break;
        }
        samples.push(days[date]);
    }
    const sum = (offset: number, count: number) =>
        samples.slice(offset, offset + count).reduce((a, b) => a + b, 0);
    const weeks = Array.from({ length: Math.floor(samples.length / 7) }, (_, i) =>
        sum(i * 7, 7),
    ).toReversed();
    return {
        week: samples.length >= 7 ? sum(0, 7) : undefined,
        month: samples.length >= 30 ? sum(0, 30) : undefined,
        weeks,
    };
}
