// Every git of the dev tooling's .mjs scripts, as apps/gbench/src/lib/git.ts runs the TypeScript side's (node runs
// these, without TypeScript): in the folder it names, the caller's environment less what pins git to one repository,
// the list both read (T35).
import { spawnSync } from "node:child_process";
import PINNING_NAMES from "../apps/gbench/src/lib/git-pinning.json" with {
	type: "json",
};

const PINNING = new Set(PINNING_NAMES);
const GIT_LIMIT_MS = 60_000;
const GIT_OUTPUT_MOST = 1e9;

/** The environment of a command that runs git itself (a test run): the caller's, unpinned. */
export const gitEnvironment = () =>
	Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !PINNING.has(name)),
	);

/** `git -C folder …args`: `{ isDone, output, refusal }`. */
export function git(folder, ...args) {
	const ran = spawnSync("git", ["-C", folder, ...args], {
		encoding: "utf8",
		env: gitEnvironment(),
		windowsHide: true,
		timeout: GIT_LIMIT_MS,
		maxBuffer: GIT_OUTPUT_MOST,
	});
	return {
		isDone: ran.status === 0,
		output: ran.stdout ?? "",
		refusal: (ran.stderr || String(ran.error ?? "")).trim(),
	};
}
