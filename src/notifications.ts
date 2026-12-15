type Severity = "warning" | "failure" | "info";
type Notice = { severity: Severity; text: string };

function parse(output: string, fallback: Severity) {
    const rows: Notice[] = [];
    let current: Notice | undefined;
    const plain = output
        .split("\u001b")
        .map((part) => part.replace(/^\[[0-9;]*m/u, ""))
        .join("");
    for (const line of plain.split(/\r?\n/u)) {
        const text = line.trim();
        if (!text) {
            continue;
        }
        const prefix =
            /^(?:==>\s*)?(?:(warn(?:ing)?|error|fatal|info|note)(?:\s*:|\s*$)|\[(warn(?:ing)?|error|fatal|info|note)\])/iu.exec(
                text,
            );
        const level = (prefix?.[1] ?? prefix?.[2])?.toLowerCase();
        const heading = text.startsWith("==>");
        if (
            !prefix &&
            !heading &&
            current &&
            (/^\s/u.test(line) ||
                current.text.endsWith(":") ||
                !current.text ||
                (current.text.includes("from untrusted tap ") && /^Run .?brew trust /u.test(text)))
        ) {
            current.text = [current.text, text].filter(Boolean).join("\n");
            continue;
        }
        let severity = fallback;
        if (level === "error" || level === "fatal") {
            severity = "failure";
        } else if (level?.startsWith("warn")) {
            severity = "warning";
        } else if (level || heading) {
            severity = "info";
        }
        current = {
            severity,
            text: prefix ? text.slice(prefix[0].length).trim() : text.replace(/^==>\s*/u, ""),
        };
        rows.push(current);
    }
    return rows;
}

export function notifications(warning: string, error: string) {
    const seen = new Set<string>();
    return [...parse(error, "failure"), ...parse(warning, "warning")].filter(({ text }) => {
        if (!trustTarget(text)) {
            return true;
        }
        if (seen.has(text)) {
            return false;
        }
        seen.add(text);
        return true;
    });
}

// Only extract a tap identifier. Never execute text from a warning.
export function trustTarget(text: string) {
    const match =
        /^Skipping ([a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*) because it is not trusted\.(?:\s|$)/iu.exec(
            text,
        ) ??
        /^Refusing to load (?:formula|cask) \S+ from untrusted tap ([a-z0-9][a-z0-9_.-]*\/[a-z0-9][a-z0-9_.-]*)\.(?:\s|$)/iu.exec(
            text,
        );
    if (!match) {
        return undefined;
    }
    const tap = match[1];
    const commands = [
        ...text.matchAll(/brew trust (?:--tap )?([\w.-]+\/[\w.-]+)(?=[`'".\s]|$)/giu),
    ];
    return commands.every((c) => c[1] === tap) ? tap : undefined;
}
