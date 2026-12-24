import type { Manager } from "./components/managers";
export const commands = {
    uvx: "",
    bunx: "",
    npx: "",
    android: "sdkmanager",
    skills: "npx",
    brew: "brew install --formula",
    rustup: "rustup",
    cargo: "cargo install --locked",
    go: "go install",
    dart: "dart pub global activate",
    pip: "python3 -m pip install",
    pipx: "pipx install",
    uv: "uv tool install",
    bun: "bun add -g",
    npm: "npm install -g",
    pnpm: "pnpm add -g",
    mise: "mise install",
    ollama: "ollama pull",
    mas: "mas install",
} as const satisfies Record<Manager, string>;
export function manualCommand(manager: Manager, id: string, cask = false) {
    if (!id || id.length > 512 || id.includes("..")) {
        return "";
    }
    switch (manager) {
        case "rustup": {
            const [kind, chain, name, ...extra] = id.split("/");
            if (extra.length || !/^[a-z0-9][\w.-]*$/iu.test(chain ?? "") || !chain) {
                return "";
            }
            if (kind === "toolchain" && !name) {
                return "rustup toolchain install " + chain + " --no-self-update";
            }
            return (kind === "target" || kind === "component") &&
                name &&
                /^[a-z0-9][\w.-]*$/iu.test(name)
                ? "rustup " + kind + " add " + name + " --toolchain " + chain
                : "";
        }
        case "uvx":
        case "npx":
        case "bunx":
            return "";
        case "skills": {
            const parts = /^https:\/\/skills\.sh\/([\w.-]+)\/([\w.-]+)\/([a-z0-9][\w.-]*)$/iu.exec(
                id,
            );
            return parts
                ? `npx --yes skills@1.11.0 add https://github.com/${parts[1]}/${parts[2]} --skill ${parts[3]} --global --agent universal`
                : "";
        }
        case "android":
            return /^[a-z0-9][\w.-]*(?:[;/][a-z0-9][\w.-]*)*$/iu.test(id)
                ? `sdkmanager --install '${id}'`
                : "";
        case "mas":
            if (!/^\d+$/u.test(id)) {
                return "";
            }
            break;
    }
    if (!/^(?:@[\w.-]+\/)?[a-z0-9][\w.+@:/-]*$/iu.test(id) || id.includes("://")) {
        return "";
    }
    const prefix = manager === "brew" && cask ? "brew install --cask" : commands[manager];
    return prefix + " " + id + (manager === "go" ? "@latest" : "");
}
