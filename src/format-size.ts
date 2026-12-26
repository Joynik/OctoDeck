const units = [
    ["B", "KiB", "MiB", "GiB", "TiB"],
    ["Б", "КиБ", "МиБ", "ГиБ", "ТиБ"],
    ["Б", "КіБ", "МіБ", "ГіБ", "ТіБ"],
];
const numbers = ["en", "ru", "uk"].map(
    (locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
);
export function formatSize(bytes: number | undefined | null, lang: number) {
    if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
        return "—";
    }
    const unit = Math.max(0, Math.min(4, Math.floor(Math.log2(bytes || 1) / 10)));
    return numbers[lang].format(bytes / 1024 ** unit) + " " + units[lang][unit];
}
