import { expect, test } from "bun:test";

import { tapPackages } from "../src/tap-packages";

test("keep one stable SBX and retain installed variants in the installed filter", () => {
    const ids = ["sbx@0.9.0", "sbx@nightly", "sbx@rc", "sbx@0.56.0", "sbx"].map(
        (s) => "docker/tap/" + s,
    );
    const packages = [{ id: ids[0], current: "0.9.0" }];
    const list = tapPackages(ids, packages, false);
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe("sbx");
    expect(list[0].installed).toEqual(["sbx@0.9.0"]);
    expect(tapPackages(ids, packages, true)[0].item).toBe(packages[0]);
});
test("choose the largest numeric version and preserve distinct names", () => {
    expect(
        tapPackages(["python@3.9", "python@3.13", "other-app", "app@beta"], [], false).map(
            (v) => v.name,
        ),
    ).toEqual(["python@3.13", "other-app", "app@beta"]);
});
