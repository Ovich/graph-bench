// Every git the repository runs, here and in the tests (tools/git.mjs is its twin for node): in the folder it names, in
// the caller's environment less what pins git to one repository (git-pinning.json). An inherited GIT_DIR (`git bisect
// run`, a hook, `rebase --exec` set it) would override the folder and act on its repository instead: a `git init` there
// reinitialised the shared repository as bare (T35). tests/conventions/windows-hide.test.ts holds every git to this file.
import { spawnSync } from "node:child_process";
import PINNING_NAMES from "./git-pinning.json";

const PINNING = new Set(PINNING_NAMES);
/** One git's bound: under load a verb's git took seconds, never this. */
const GIT_LIMIT_MS = 60_000;
/** A diff or a blame of a large tree is read whole. */
const GIT_OUTPUT_MOST = 1e9;

/** What a git said: its output when done, its refusal when not. */
export interface GitAnswer {
	isDone: boolean;
	output: string;
	refusal: string;
}

/** The environment of a command that runs git itself (a test run, an install): the caller's, unpinned. */
export const gitEnvironment = (): NodeJS.ProcessEnv =>
	Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !PINNING.has(name)),
	);

/** `git -C folder …args`, `input` on its stdin. */
export function gitFed(
	folder: string,
	input: string | undefined,
	...args: string[]
): GitAnswer {
	const ran = spawnSync("git", ["-C", folder, ...args], {
		encoding: "utf8",
		env: gitEnvironment(),
		windowsHide: true,
		timeout: GIT_LIMIT_MS,
		maxBuffer: GIT_OUTPUT_MOST,
		input,
	});
	return {
		isDone: ran.status === 0,
		output: ran.stdout ?? "",
		refusal: (ran.stderr || String(ran.error ?? "")).trim(),
	};
}

/** `git -C folder …args`. */
export const git = (folder: string, ...args: string[]): GitAnswer =>
	gitFed(folder, undefined, ...args);

/** The same in its own process, the caller answering meanwhile (T38: three git runs per start held the instance). */
export async function gitSoon(
	folder: string,
	...args: string[]
): Promise<GitAnswer> {
	try {
		const ran = Bun.spawn(["git", "-C", folder, ...args], {
			env: gitEnvironment(),
			windowsHide: true,
			timeout: GIT_LIMIT_MS,
		});
		const [output, refusal] = await Promise.all([
			new Response(ran.stdout).text(),
			new Response(ran.stderr).text(),
		]);
		return {
			isDone: (await ran.exited) === 0,
			output,
			refusal: refusal.trim(),
		};
	} catch (error) {
		// no git: refused, as the synchronous read says
		return { isDone: false, output: "", refusal: String(error) };
	}
}
