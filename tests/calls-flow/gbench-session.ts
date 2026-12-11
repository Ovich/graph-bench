// What each calls-flow test stands on (calls#D26): gbench run from source in a scratch folder with its own home,
// against an example served against the examples' stand-in for Anthropic. Skipped, saying so, when GBENCH_STUB or
// the language's example URL is unset.
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const mainScript = resolve(import.meta.dir, "../../apps/gbench/src/main.ts");
const VERB_LIMIT_MS = 100_000;
export const FLOW_TEST_LIMIT_MS = 240_000;

export const servedExamples = [
	{
		lang: "js",
		url: process.env.GBENCH_EXAMPLE_JS,
		variable: "GBENCH_EXAMPLE_JS",
	},
	{
		lang: "py",
		url: process.env.GBENCH_EXAMPLE_PY,
		variable: "GBENCH_EXAMPLE_PY",
	},
] as const;

/** Why a story is skipped on this example, or undefined when it runs. */
export function skipReasonOf(
	example: (typeof servedExamples)[number],
): string | undefined {
	if (!process.env.GBENCH_STUB) return "GBENCH_STUB unset";
	if (!example.url) return `${example.variable} unset`;
	return undefined;
}

export interface VerbResult {
	code: number;
	out: string;
}

/** One scratch folder and home; its instance stopped by `stop()`. */
export function gbenchSession() {
	const scratch = mkdtempSync(join(tmpdir(), "gb-calls-flow-"));
	const home = join(scratch, "home");
	const folder = join(scratch, "folder");
	mkdirSync(home, { recursive: true });
	mkdirSync(folder, { recursive: true });
	const env = {
		...process.env,
		HOME: home,
		USERPROFILE: home,
		GBENCH_HOME: join(home, ".graph-bench"),
		GBENCH_NO_HUB: "1",
		NO_COLOR: "1",
		COLUMNS: "200",
	};
	let used = false;
	let recording = false;
	const gbench = async (...args: string[]): Promise<VerbResult> => {
		used = true;
		// recording#D1: recording is off by default; the flows test what a recorded run keeps, so it is turned on once
		if (!recording && args[0] !== "--stop") {
			recording = true;
			await gbench("record", "on");
		}
		const verb = Bun.spawn(["bun", mainScript, ...args], {
			cwd: folder,
			windowsHide: true,
			env,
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
		folder,
		gbench,
		/** Writes `input` to a file of the folder and returns its path. */
		inputFile: async (name: string, input: unknown) => {
			const path = join(folder, name);
			await Bun.write(path, JSON.stringify(input));
			return path;
		},
		/** Stops the folder's instance, when a verb started one. */
		stop: async () => {
			if (used) await gbench("--stop");
		},
	};
}

/** The run's address from a run's first line, `agent_js/r1  success`. */
export const runAddressOf = (out: string): string | undefined =>
	out.match(/^(\w+\/[\w-]+)\s{2}/m)?.[1];

/** The calls part of `show <run>`: each row's number (`0001`) or `-` for a tool or a custom row (piped output uses ASCII marks, PR #48), and its line. */
export const callRowsOf = (out: string) =>
	[...out.matchAll(/^ {2}(\d{4}|-)\s+(.*)$/gm)].map(([, number, line]) => ({
		number,
		line: line ?? "",
	}));
