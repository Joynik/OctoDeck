type Counts = Record<string, string>;
export function velocity(current: Counts, total: Counts, days: number, span: number): Counts {
    const rates: Counts = {};
    for (const [key, value] of Object.entries(current)) {
        const n = Number(value);
        const previous = Number(total[key]) - n;
        // A handful of installs can produce misleading growth percentages.
        if (
            Number.isSafeInteger(n) &&
            n >= 0 &&
            Number.isSafeInteger(previous) &&
            previous >= 10 &&
            span > days &&
            days > 0
        ) {
            rates[key] = String(Math.round(100 * ((n * (span - days)) / (previous * days) - 1)));
        }
    }
    return rates;
}
