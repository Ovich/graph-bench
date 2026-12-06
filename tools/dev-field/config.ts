// Dev tooling, never shipped: what `bun run dev:field` was asked, from its flags, `.dev-field.json` and the defaults.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** JOBAPP's instance home: the folder the default viewer reads (never written). */
export const defaultRecords = (home: string = homedir()) =>
	join(home, ".graph-bench", "projects", "294b54ae53cb90d7");
/** The one fixed URL: 127.0.0.1 only. */
export const DEV_PORT = 2190;
/** What `--examples` runs besides the page on 2190 (ports 2190+ only). */
export const EXAMPLES_PORTS = {
	instance: 2192,
	py: 2193,
	stub: 2194,
	empty: 2195,
} as const;

export type DevCommand =
	| { kind: "viewer"; records: string; open: boolean }
	| { kind: "examples"; open: boolean }
	| { kind: "feed"; scenario: string };

/** `bun run dev:field [--records <folder>] [--examples] [--no-open]`, `bun run dev:field feed [<scenario>]`. */
export function parseCommand(
	argv: string[],
	repoRoot: string,
	home: string = homedir(),
): DevCommand {
	if (argv[0] === "feed") return { kind: "feed", scenario: argv[1] ?? "all" };
	const open = !argv.includes("--no-open");
	if (argv.includes("--examples")) return { kind: "examples", open };
	const flag = argv.indexOf("--records");
	if (flag >= 0 && !argv[flag + 1]) throw new Error("--records needs a folder");
	const file = join(repoRoot, ".dev-field.json");
	const fromFile = existsSync(file)
		? (JSON.parse(readFileSync(file, "utf8")) as { records?: string })
		: {};
	const asked = flag >= 0 ? argv[flag + 1] : fromFile.records;
	return {
		kind: "viewer",
		records: resolve(asked ?? defaultRecords(home)),
		open,
	};
}
