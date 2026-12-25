// Every `langgraph.json` below a folder: in a monorepo the bench is run at the root and the graphs are served from a
// package. Only inside a git checkout, and only so far: a home folder is never searched.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkoutOf } from "./repository";

const CONFIG_FILE = "langgraph.json";
const SKIPPED = /^(\..*|node_modules|venv|__pycache__|dist|build)$/;
const FOLDERS_MOST = 5_000;
/** The page's state asks every second and the hook settings every 30 s: a search is kept this long (T19). */
const KEPT_MS = 60_000;
const kept = new Map<string, { found: string[]; at: number }>();

export function langGraphConfigsBelow(root: string): string[] {
	const held = kept.get(root);
	if (held && performance.now() - held.at < KEPT_MS) return held.found;
	// a folder that is no checkout yet (a version's copy before its commit is put there) is searched again once it is
	if (!checkoutOf(root)) return [];
	const found = searched(root);
	kept.set(root, { found, at: performance.now() });
	return found;
}

/** A checkout whose commit was just switched: its next search reads it anew. */
export function forgetLangGraphConfigsBelow(root: string): void {
	kept.delete(root);
}

/** Nearest folders first; a nested checkout (a worktree kept inside the repository) is another's. */
function searched(root: string): string[] {
	const found: string[] = [];
	const folders = [root];
	for (let at = 0; at < folders.length && at < FOLDERS_MOST; at++) {
		const folder = folders[at] as string;
		if (at > 0 && existsSync(join(folder, ".git"))) continue;
		let entries: ReturnType<typeof entriesOf>;
		try {
			entries = entriesOf(folder);
		} catch {
			continue;
		}
		for (const entry of entries)
			if (entry.name === CONFIG_FILE) found.push(join(folder, entry.name));
			else if (entry.isDirectory() && !SKIPPED.test(entry.name))
				folders.push(join(folder, entry.name));
	}
	return found;
}

/** By name, so the servers are listed alike on every OS: readdir's order is the file system's (NTFS sorted, ext4 not; T91). */
const entriesOf = (folder: string) =>
	readdirSync(folder, { withFileTypes: true }).sort((one, other) =>
		one.name < other.name ? -1 : one.name > other.name ? 1 : 0,
	);

/** A LangGraph server's env file: its text (none where no file is yet), where it is, and the `langgraph.json` folder. */
export interface ServerEnvFile {
	text: string | undefined;
	file: string;
	folder: string;
}

/**
 * The env file the server of `langgraph.json` in `folder` starts with: its `env` file, else `.env` beside it; `env` given
 * as an object is its variables, as lines, `langgraph.json` the file that holds them.
 */
export function envFileOf(config: {
	folder: string;
	env?: unknown;
}): ServerEnvFile {
	const { folder, env } = config;
	if (typeof env === "object" && env !== null)
		return {
			text: Object.entries(env)
				.filter(([, value]) => typeof value === "string")
				.map(([key, value]) => `${key}=${value}`)
				.join("\n"),
			file: join(folder, CONFIG_FILE),
			folder,
		};
	const file = resolve(folder, typeof env === "string" ? env : ".env");
	let text: string | undefined;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		// no such file yet: `capture on` makes it
	}
	return { text, file, folder };
}
