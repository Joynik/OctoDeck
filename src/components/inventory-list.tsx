import * as React from "react";

import { TableBody } from "./ui/table";

// One position per route. A changed filter or page starts at the top.
const positions = new Map<string, { filter: string; top: number }>();
export function InventoryScroll({
    ready,
    route,
    filter,
    children,
}: {
    ready: boolean;
    route: string;
    filter: string;
    children: React.ReactNode;
}) {
    const ref = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => {
        const el = ref.current;
        if (!el || !ready) {
            return undefined;
        }
        const saved = positions.get(route);
        const top = saved?.filter === filter ? saved.top : 0;
        el.scrollTop = top;
        const store = () => {
            positions.set(route, { filter, top: el.scrollTop });
        };
        el.addEventListener("scroll", store);
        return () => {
            el.removeEventListener("scroll", store);
            if (el.clientHeight) {
                store();
            }
        };
    }, [ready, route, filter]);
    return (
        <div className="scroll" ref={ref}>
            {children}
        </div>
    );
}
const overscan = 6;
export function rowRange(count: number, top: number, height: number, size: number) {
    if (count <= 36 || !height || !size) {
        return [0, count] as const;
    }
    const first = Math.max(0, Math.min(count - 1, Math.floor(top / size)) - overscan);
    return [first, Math.min(count, Math.ceil((top + height) / size) + overscan)] as const;
}
function Gap({ height }: { height: number }) {
    const style = React.useMemo(() => ({ height }), [height]);
    return height > 0 ? (
        <tr aria-hidden="true" className="row-gap" style={style}>
            <td aria-hidden="true" colSpan={3}>
                {" "}
            </td>
        </tr>
    ) : null;
}
export function InventoryBody<T>({
    items,
    children,
}: {
    items: T[];
    children: (row: T) => React.ReactNode;
}) {
    const ref = React.useRef<HTMLTableSectionElement>(null);
    const count = items.length;
    const [viewport, set] = React.useState({ top: 0, height: 720, size: 54 });
    React.useLayoutEffect(() => {
        const body = ref.current;
        const scroll = body?.closest<HTMLElement>(".scroll");
        if (!body || !scroll || count <= 36) {
            return undefined;
        }
        let frame = 0;
        const measure = () => {
            const row = body.querySelector("tr:not(.row-gap)");
            const size = row?.getBoundingClientRect().height;
            if (!scroll.clientHeight || !size) {
                return;
            }
            const top = scroll.scrollTop;
            const height = scroll.clientHeight;
            set((prev) =>
                prev.top === top && prev.height === height && prev.size === size
                    ? prev
                    : { top, height, size },
            );
        };
        const schedule = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(measure);
        };
        const observer = new ResizeObserver(schedule);
        observer.observe(scroll);
        observer.observe(body);
        scroll.addEventListener("scroll", schedule);
        schedule();
        return () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
            scroll.removeEventListener("scroll", schedule);
        };
    }, [count]);
    const { top, height, size } = viewport;
    const [start, end] = rowRange(count, top, height, size);
    return (
        <TableBody ref={ref}>
            <Gap height={start * size} />
            {items.slice(start, end).map(children)}
            <Gap height={(count - end) * size} />
        </TableBody>
    );
}
