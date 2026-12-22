// The C1 regression checklist's CLI steps as flow tests (T135): gbench from source in a scratch folder with its own home
// (the test-home rule: GBENCH_HOME a temp folder, no hub, no key), each verb exactly as typed, recording left to the step.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const mainScript = resolve(
	import.meta.dir,
	"../../apps/gbench/src/main.ts",
);
const VERB_LIMIT_MS = 100_000;
export const STEP_LIMIT_MS = 300_000;

export interface Said {
	code: number;
	out: string;
}

/** A scratch folder (or `folder`) and its own home; `stop()` stops the folder's instance when a verb started one. */
export function regressionSession(folder?: string) {
	const scratch = mkdtempSync(join(tmpdir(), "gb-regression-"));
	const home = join(scratch, "home");
	const cwd = folder ?? join(scratch, "folder");
	mkdirSync(home, { recursive: true });
	mkdirSync(cwd, { recursive: true });
	const {
		GBENCH_ANTHROPIC_API_KEY: _key,
		GBENCH_ANTHROPIC_BASE_URL: _base,
		GBENCH_HOME: _home,
		...inherited
	} = process.env;
	const env: Record<string, string | undefined> = {
		...inherited,
		HOME: home,
		USERPROFILE: home,
		GBENCH_HOME: join(home, ".graph-bench"),
		GBENCH_NO_HUB: "1",
		GBENCH_NO_UPDATE_CHECK: "1",
		NO_COLOR: "1",
		COLUMNS: "200",
	};
	let used = false;
	const gbenchWith = async (
		extra: Record<string, string>,
		args: string[],
	): Promise<Said> => {
		used = true;
		const verb = Bun.spawn(["bun", "--no-env-file", mainScript, ...args], {
			cwd,
			windowsHide: true,
			env: { ...env, ...extra },
			timeout: VERB_LIMIT_MS,
			stdout: "pipe",
			stderr: "pipe",
		});
		const [out, err, code] = await Promise.all([
			new Response(verb.stdout).text(),
			new Response(verb.stderr).text(),
			verb.exited,
		]);
		return { code, out: `${out}${err}` };
	};
	return {
		folder: cwd,
		home: env.GBENCH_HOME as string,
		env,
		gbench: (...args: string[]) => gbenchWith({}, args),
		/** agent_js's input, a user's message, written in the folder: its path for `--input-file`. */
		agentInput: () => {
			const path = join(cwd, "agent-input.json");
			writeFileSync(
				path,
				JSON.stringify({
					messages: [
						{
							role: "user",
							content: "Count the words of: the quick brown fox",
						},
					],
				}),
			);
			return path;
		},
		/** One verb with more variables in its environment (a key, as a shell may carry one). */
		gbenchWith,
		stop: async () => {
			if (used) await gbenchWith({}, ["--stop"]);
		},
	};
}

/** The runnable lines a verb printed: `next:` lines whose words fill nothing (no `<…>`). */
export const nextLinesOf = (out: string): string[] =>
	[...out.matchAll(/^next: (gbench .*)$/gm)]
		.map(([, line]) => line as string)
		.filter((line) => !line.includes("<"));

/** A printed line's words, as a shell splits them: quotes `'…'` and `"…"` kept whole. */
export const wordsOf = (line: string): string[] =>
	[...line.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)].map(
		([, single, double, bare]) => (single ?? double ?? bare) as string,
	);
