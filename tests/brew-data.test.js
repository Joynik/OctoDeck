import { expect, test } from "bun:test";

import { isPackage, parseServices, parseTaps, parseTrust } from "../src/brew-data.ts";

test("unknown tap trust stays unknown and invalid payloads are rejected", () => {
    const tap = { name: "user/tools", official: false, trusted: null, formulae: 0, casks: 0 };
    expect(parseTaps(JSON.stringify([tap]))[0].trusted).toBeNull();
    expect(() => parseTaps(JSON.stringify([{ ...tap, trusted: "false" }]))).toThrow();
    expect(() => parseTrust(JSON.stringify({ tap, added: [{}], message: "OK" }))).toThrow();
    expect(parseTrust(JSON.stringify({ tap, added: [], message: "OK" })).tap.name).toBe(tap.name);
});
test("reject malformed services and dependencies before rendering", () => {
    expect(() => parseServices('[{"name":42}]')).toThrow();
    expect(parseServices('[{"name":"db","status":"none","user":null}]')[0].user).toBeUndefined();
    const row = {
        name: "x",
        id: "x",
        tap: "homebrew/core",
        description: "",
        current: "1",
        latest: "2",
        pinned: false,
        cask: false,
        outdated: true,
        dependency: false,
        dependencies: [["y", false]],
    };
    expect(isPackage(row)).toBe(true);
    expect(isPackage({ ...row, dependencies: [null] })).toBe(false);
});
test("service metadata includes log paths but never returns environment or command fields", () => {
    const [row] = parseServices(
        JSON.stringify([
            {
                name: "db",
                status: "started",
                user: "root",
                command: "private",
                log_path: "/logs/db.log",
                error_log_path: "/logs/error.log",
            },
        ]),
    );
    expect(row.log_path).toBe("/logs/db.log");
    expect(row.error_log_path).toBe("/logs/error.log");
    expect(row).not.toHaveProperty("command");
});
