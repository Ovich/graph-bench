// Dev tooling, never shipped: what `bun run dev:field` was asked, from its flags, `.dev-field.json` and the defaults.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** the field project's instance home: the folder the default viewer reads (never written). */
const defaultRecords = (home: string = homedir()) =>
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
/** What the `store` and `experiment` feeds run on: the JS example under `gbench record`, and a stand-in of its own when
 * `--examples`' one does not answer. */
export const JS_STACK_PORTS = {
	js: 2196,
	stub: 2197,
} as const;

type DevCommand =
	| { kind: "viewer"; records: string; open: boolean }
	| { kind: "examples"; open: boolean; devHome?: string }
	| { kind: "feed"; scenario: string; devHome?: string };

/** `--home <folder>`: the dev home in place of `.dev-field/` (the verifier kit's environments, a short temp path). */
function devHomeOf(argv: string[]): { devHome?: string } {
	const flag = argv.indexOf("--home");
	if (flag < 0) return {};
	const asked = argv[flag + 1];
	if (!asked) throw new Error("--home needs a folder");
	return { devHome: resolve(asked) };
}

/** `bun run dev:field [--records <folder>] [--examples] [--no-open] [--home <folder>]`, `bun run dev:field feed [<scenario>] [--home <folder>]`. */
export function parseCommand(
	argv: string[],
	repoRoot: string,
	home: string = homedir(),
): DevCommand {
	if (argv[0] === "feed")
		return {
			kind: "feed",
			scenario: argv[1] && !argv[1].startsWith("--") ? argv[1] : "all",
			...devHomeOf(argv),
		};
	const open = !argv.includes("--no-open");
	if (argv.includes("--examples"))
		return { kind: "examples", open, ...devHomeOf(argv) };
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
