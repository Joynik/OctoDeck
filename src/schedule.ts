export function due(mode: number, last: number, now: number, focus: boolean) {
    const delay = [0, 300000, 3600000, 86400000][mode];
    return !!delay && (mode !== 1 || focus) && now - last >= delay;
}
export function newer(tag: string, version: string) {
    if (!/^v?\d+\.\d+\.\d+$/.test(tag)) {
        return false;
    }
    const current = version.split(".").map(Number);
    const delta = tag
        .replace(/^v/, "")
        .split(".")
        .map((v, i) => Number(v) - current[i]);
    return (delta.find((n) => n !== 0) ?? 0) > 0;
}
