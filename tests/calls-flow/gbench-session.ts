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

interface VerbResult {
	code: number;
	out: string;
}

/**
 * One scratch folder and home; its instance stopped by `stop()`. key-per-send#1251: `send` is what a CLI `resend`
 * carries (the key and base URL); it rides on every call but the first, which starts the instance, so the instance
 * never holds them. `bare` runs one verb without them.
 */
export function gbenchSession(send: Record<string, string> = {}) {
	// short, and the bench's home in it: a version's Python packages pass Windows' 260 characters under longer ones
	const scratch = mkdtempSync(join(tmpdir(), "gb-"));
	const home = join(scratch, "home");
	const benchHome = join(scratch, "b");
	const folder = join(scratch, "folder");
	mkdirSync(home, { recursive: true });
	mkdirSync(folder, { recursive: true });
	const { GBENCH_ANTHROPIC_API_KEY, GBENCH_ANTHROPIC_BASE_URL, ...inherited } =
		process.env;
	const env = {
		...inherited,
		HOME: home,
		USERPROFILE: home,
		GBENCH_HOME: benchHome,
		GBENCH_NO_HUB: "1",
		NO_COLOR: "1",
		COLUMNS: "200",
	};
	let used = false;
	let recording = false;
	const verbOf = async (
		args: string[],
		withSend: boolean,
	): Promise<VerbResult> => {
		used = true;
		// recording#D1: recording is off by default; the flows test what a recorded run keeps, so it is turned on once,
		// by the call that starts the instance, without the send variables (key-per-send#1251)
		if (!recording && args[0] !== "--stop") {
			recording = true;
			await verbOf(["record", "on"], false);
		}
		// CLI decision 2: a graph's first run with no cap set goes on the person's yes; these runs are the stand-in's, $0
		const typed =
			args[0] === "run" && !args.includes("--ok")
				? [...args, "--ok", "the stand-in, nothing paid"]
				: args;
		const verb = Bun.spawn(["bun", "--no-env-file", mainScript, ...typed], {
			cwd: folder,
			windowsHide: true,
			env: withSend ? { ...env, ...send } : env,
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
	const gbench = (...args: string[]) => verbOf(args, true);
	return {
		folder,
		/** Where its records are, for a test that writes some before the first verb. */
		benchHome,
		gbench,
		/** One verb without the send variables, as from a shell with no key (key-per-send#1251). */
		bare: (...args: string[]) => verbOf(args, false),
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

/**
 * Sets the project's spending cap in the person's words, so a paid send goes: a graph's run once one of it was priced, a
 * lab's changed send.
 */
export async function capSet(
	session: Pick<ReturnType<typeof gbenchSession>, "gbench">,
	dollars: number,
): Promise<void> {
	const set = await session.gbench(
		"budget",
		String(dollars),
		"--ok",
		`yes, up to $${dollars} on the stand-in`,
	);
	if (set.code !== 0) throw new Error(`cap not set: ${set.out}`);
}

/** The run's address from a run's first line, `agent_js/r1  success`. */
export const runAddressOf = (out: string): string | undefined =>
	out.match(/^(\w+\/[\w-]+)\s{2}/m)?.[1];

/** The calls part of `show <run>`: each row's number (`0001`) or `—` for a tool, and its line. */
export const callRowsOf = (out: string) =>
	[...out.matchAll(/^ {2}(\d{4}|—)\s+(.*)$/gm)].map(([, number, line]) => ({
		number,
		line: line ?? "",
	}));
