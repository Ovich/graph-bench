// The rubric's scripts, run by the bench (grading-v2 phase 1): a check names a built-in or a file of the project's checks
// folder in the bench's home, never the project's repository. A script reads one reply as its reader sees it, with the
// case's sources, and answers pass or fail with why; one that has nothing to read (no sources) answers nothing, never a pass.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { CheckMark } from "../records";

/** What a script is given, one reply at a time. */
export interface CheckInput {
	reply: string;
	/** The case's sources: its `--sources` text and the messages both sides were sent, one text; "" when none. */
	sources: string;
	case: string;
	/** What follows the script's name in the rubric: `45-65`, `ignore ^20\d\d$`. */
	arg: string;
}

/** A script as the rubric names it: its name, then its argument. */
export const scriptParts = (script: string): { name: string; arg: string } => {
	const [name = "", ...rest] = script.trim().split(/\s+/);
	return { name, arg: rest.join(" ") };
};

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** `45-65`, `-65`, `45-`, or one number for at most it. */
function wordRange(arg: string): { min?: number; max?: number } | undefined {
	const one = /^(\d+)$/.exec(arg);
	if (one) return { max: Number(one[1]) };
	const range = /^(\d*)\s*[-–]\s*(\d*)$/.exec(arg);
	if (!range || (!range[1] && !range[2])) return undefined;
	return {
		...(range[1] ? { min: Number(range[1]) } : {}),
		...(range[2] ? { max: Number(range[2]) } : {}),
	};
}

/** `ignore <regex>`: numbers it matches are skipped. */
function ignoreOf(arg: string): RegExp | undefined {
	const ignore = /^ignore\s+(.+)$/.exec(arg.trim());
	if (!ignore?.[1]) return undefined;
	try {
		return new RegExp(ignore[1]);
	} catch {
		return undefined;
	}
}

const NUMBER = /\d+(?:[.,]\d+)*/g;
const digitsOf = (number: string) => number.replace(/[.,](?=\d{3}\b)/g, "");

/** The bench's own scripts: each checks its argument as the rubric is read, and answers one reply. */
export const BUILT_IN: Record<
	string,
	{
		/** What is wrong with the argument, or nothing. */
		argError: (arg: string) => string | undefined;
		run: (input: CheckInput) => CheckMark | null;
	}
> = {
	words: {
		argError: (arg) =>
			wordRange(arg) ? undefined : "words takes a range: 45-65, -65 or 45-",
		run: ({ reply, arg }) => {
			const { min, max } = wordRange(arg) ?? {};
			const count = wordsIn(reply);
			const pass =
				(min === undefined || count >= min) &&
				(max === undefined || count <= max);
			return { pass, why: `${count} words, ${arg} asked` };
		},
	},
	"numbers-in-sources": {
		argError: (arg) =>
			!arg.trim() || ignoreOf(arg)
				? undefined
				: "numbers-in-sources takes nothing, or ignore <regex>",
		run: ({ reply, sources, arg }) => {
			if (!sources.trim()) return null;
			const ignore = ignoreOf(arg);
			const found = new Set(
				(sources.match(NUMBER) ?? []).map((each) => digitsOf(each)),
			);
			const missing = [
				...new Set(
					(reply.match(NUMBER) ?? []).filter(
						(each) => !ignore?.test(each) && !found.has(digitsOf(each)),
					),
				),
			];
			return missing.length
				? { pass: false, why: `not in the sources: ${missing.join(", ")}` }
				: { pass: true };
		},
	},
};

/** Where a project's own scripts are: its folder in the bench's home. */
export const checksFolderOf = (recordsFolder: string): string =>
	join(recordsFolder, "checks");

/** A project script's file, or the built-in. */
export const scriptFileOf = (
	recordsFolder: string,
	name: string,
): string | undefined =>
	BUILT_IN[name] ? undefined : join(checksFolderOf(recordsFolder), `${name}.mjs`);

/** What is wrong with a script the rubric names, or nothing. */
export function scriptError(
	recordsFolder: string | undefined,
	script: string,
): string | undefined {
	const { name, arg } = scriptParts(script);
	const builtIn = BUILT_IN[name];
	if (builtIn) return builtIn.argError(arg);
	if (!/^[\w-]+$/.test(name)) return `script ${name}: a built-in or a file's name`;
	if (!recordsFolder) return undefined;
	const file = scriptFileOf(recordsFolder, name);
	return file && !existsSync(file)
		? `script ${name}: no ${file}; the built-ins are ${Object.keys(BUILT_IN).join(", ")}`
		: undefined;
}

/** A script's hash, as a comparison records it: a built-in's is `built-in`. */
export function scriptHash(recordsFolder: string, script: string): string {
	const file = scriptFileOf(recordsFolder, scriptParts(script).name);
	if (!file) return "built-in";
	return createHash("sha256")
		.update(readFileSync(file))
		.digest("hex")
		.slice(0, 8);
}

/** The hidden verb the bench runs a project's script under, in its own process. */
export const CHECK_VERB = "__check";

/** The child's body: the file's default export on every input of stdin, the answers on stdout. */
export async function serveCheck(file: string): Promise<void> {
	const inputs = JSON.parse(await new Response(Bun.stdin.stream()).text()) as CheckInput[];
	const run = (await import(pathToFileURL(file).href)).default as (
		input: CheckInput,
	) => unknown;
	const answers: unknown[] = [];
	for (const input of inputs) {
		try {
			answers.push(await run(input));
		} catch (error) {
			answers.push({ error: String(error) });
		}
	}
	process.stdout.write(JSON.stringify(answers));
}

const markOf = (answer: unknown): CheckMark | null => {
	if (!answer || typeof answer !== "object") return null;
	const { pass, why } = answer as { pass?: unknown; why?: unknown };
	if (typeof pass !== "boolean") return null;
	return { pass, ...(typeof why === "string" && why ? { why } : {}) };
};

/**
 * One script on many replies: a built-in here, a project's file in a process of its own (`self` runs this program
 * again). A reply it could not read, or a script that failed, is null; a failed script says why in `failed`.
 */
export function runScript(
	recordsFolder: string,
	script: string,
	inputs: Omit<CheckInput, "arg">[],
	self: string[],
): { marks: (CheckMark | null)[]; failed?: string } {
	const { name, arg } = scriptParts(script);
	const withArg = inputs.map((input) => ({ ...input, arg }));
	const builtIn = BUILT_IN[name];
	if (builtIn) return { marks: withArg.map((input) => builtIn.run(input)) };
	const file = scriptFileOf(recordsFolder, name) as string;
	const ran = spawnSync(self[0] as string, [...self.slice(1), CHECK_VERB, file], {
		input: JSON.stringify(withArg),
		encoding: "utf8",
		timeout: 120_000,
		windowsHide: true,
		maxBuffer: 64 * 1024 * 1024,
	});
	const nothing = inputs.map(() => null);
	if (ran.status !== 0)
		return {
			marks: nothing,
			failed: `${name} failed: ${(ran.stderr || ran.error?.message || "no answer").trim().split("\n")[0]}`,
		};
	try {
		const answers = JSON.parse(ran.stdout) as unknown[];
		return { marks: inputs.map((_, at) => markOf(answers[at])) };
	} catch {
		return { marks: nothing, failed: `${name} answered no JSON` };
	}
}
