import { expect, test } from "bun:test";

import { manualCommand } from "../src/manual";
test("commands quote SDK components and reject option or shell input", () => {
    expect(manualCommand("android", "platforms;android-36")).toBe(
        "sdkmanager --install 'platforms;android-36'",
    );
    expect(manualCommand("npm", "@org/pkg")).toBe("npm install -g @org/pkg");
    expect(manualCommand("brew", "org/tap/name", true)).toBe("brew install --cask org/tap/name");
    expect(manualCommand("go", "example.org/cli")).toBe("go install example.org/cli@latest");
    expect(manualCommand("skills", "https://skills.sh/org/repo/skill")).toContain("--skill skill");
    for (const id of ["--force", "a\nb", "../foo", "x;curl", "$(x)", "x\u0000"]) {
        expect(manualCommand("npm", id)).toBe("");
    }
    for (const manager of ["uvx", "npx", "bunx"]) {
        expect(manualCommand(manager, "demo")).toBe("");
    }
});
