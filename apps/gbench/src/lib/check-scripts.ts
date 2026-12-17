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

/** Why `ignore <regex>` is no regex, or nothing. */
function ignoreError(arg: string): string | undefined {
	const ignore = /^ignore\s+(.+)$/.exec(arg.trim());
	if (!ignore?.[1])
		return "numbers-in-sources takes nothing, or ignore <regex>";
	try {
		new RegExp(ignore[1]);
		return undefined;
	} catch (error) {
		return `numbers-in-sources ignore ${ignore[1]}: not a regex: ${(error as Error).message}`;
	}
}

const NUMBER = /\d+(?:[.,]\d+)*/g;
const digitsOf = (number: string) => number.replace(/[.,](?=\d{3}\b)/g, "");

/** What `ignore <regex>` is matched against: the number and the up to 3 words after it, `10 years of career`. */
export const withWordsAfter = (
	text: string,
	match: RegExpMatchArray,
): string => {
	const after = text.slice((match.index ?? 0) + match[0].length);
	const words = /^(?:[^\S\n]*[^\s\d]+){0,3}/u.exec(after)?.[0] ?? "";
	return `${match[0]}${words}`;
};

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
			wordRange(arg)
				? undefined
				: "words takes a range: 45-65, 45- or -65, or one number for at most it",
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
		argError: (arg) => (arg.trim() ? ignoreError(arg) : undefined),
		run: ({ reply, sources, arg }) => {
			if (!sources.trim()) return null;
			const ignore = ignoreOf(arg);
			const found = new Set(
				(sources.match(NUMBER) ?? []).map((each) => digitsOf(each)),
			);
			const missing = [
				...new Set(
					[...reply.matchAll(NUMBER)]
						.filter(
							(match) =>
								!ignore?.test(withWordsAfter(reply, match)) &&
								!found.has(digitsOf(match[0])),
						)
						.map((match) => match[0]),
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
	BUILT_IN[name]
		? undefined
		: join(checksFolderOf(recordsFolder), `${name}.mjs`);

/** What is wrong with a script the rubric names, or nothing. */
export function scriptError(
	recordsFolder: string | undefined,
	script: string,
): string | undefined {
	const { name, arg } = scriptParts(script);
	const builtIn = BUILT_IN[name];
	if (builtIn) return builtIn.argError(arg);
	if (!/^[\w-]+$/.test(name))
		return `script ${name}: a built-in or a file's name`;
	if (!recordsFolder) return undefined;
	const file = scriptFileOf(recordsFolder, name);
	return file && !existsSync(file)
		? `script ${name}: no ${file}; the built-ins are ${Object.keys(BUILT_IN).join(", ")}`
		: undefined;
}

/** What is wrong with a rubric's scripts in this project, or nothing: the first a check names that cannot run. */
export const scriptsError = (
	recordsFolder: string,
	checks: readonly { by?: string; script?: string }[] | undefined,
): string | undefined =>
	(checks ?? [])
		.flatMap((check) =>
			check.by === "script" && check.script !== undefined
				? [scriptError(recordsFolder, check.script)]
				: [],
		)
		.find(Boolean);

/** A script's hash, as a comparison records it: a built-in's is `built-in`. */
export function scriptHash(recordsFolder: string, script: string): string {
	const file = scriptFileOf(recordsFolder, scriptParts(script).name);
	if (!file) return "built-in";
	return createHash("sha256")
		.update(readFileSync(file))
		.digest("hex")
		.slice(0, 8);
}

/** How long a project's script may take on one reply; the bound the skill states. */
export const SCRIPT_SECONDS_PER_REPLY = 10;

/** The hidden verb the bench runs a project's script under, in its own process. */
export const CHECK_VERB = "__check";

/** The child's body: the file's default export on every input of stdin, the answers on stdout. */
export async function serveCheck(file: string): Promise<void> {
	const inputs = JSON.parse(
		await new Response(Bun.stdin.stream()).text(),
	) as CheckInput[];
	const run = (await import(pathToFileURL(file).href)).default as (
		input: CheckInput,
	) => unknown;
	const answers: unknown[] = [];
	for (const input of inputs) {
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			answers.push(
				await Promise.race([
					Promise.resolve().then(() => run(input)),
					new Promise((_, reject) => {
						timer = setTimeout(
							() =>
								reject(new Error(`took over ${SCRIPT_SECONDS_PER_REPLY} s`)),
							SCRIPT_SECONDS_PER_REPLY * 1000,
						);
					}),
				]),
			);
		} catch (error) {
			answers.push({ error: String(error) });
		} finally {
			clearTimeout(timer);
		}
	}
	process.stdout.write(JSON.stringify(answers));
}

/** A script's answer as a mark, or why it is none: a throw, or another shape than `{ pass, why }`. */
const markOf = (answer: unknown): CheckMark | string => {
	if (answer && typeof answer === "object" && "error" in answer)
		return `throws: ${String((answer as { error: unknown }).error)}`;
	if (answer === null) return "nothing to read";
	if (
		!answer ||
		typeof answer !== "object" ||
		typeof (answer as { pass?: unknown }).pass !== "boolean"
	)
		return `answered ${JSON.stringify(answer) ?? String(answer)}, expected { pass, why }`;
	const { pass, why } = answer as { pass: boolean; why?: unknown };
	return { pass, ...(typeof why === "string" && why ? { why } : {}) };
};

/** The reasons a script gave no mark, counted: `throws: Error: boom on 24 replies`. */
function failedOf(name: string, reasons: string[]): string | undefined {
	const counted = new Map<string, number>();
	for (const reason of reasons)
		if (reason !== "nothing to read")
			counted.set(reason, (counted.get(reason) ?? 0) + 1);
	if (!counted.size) return undefined;
	return `${name} ${[...counted].map(([reason, n]) => `${reason} on ${n} ${n === 1 ? "reply" : "replies"}`).join("; ")}`;
}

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
	const ran = spawnSync(
		self[0] as string,
		[...self.slice(1), CHECK_VERB, file],
		{
			input: JSON.stringify(withArg),
			encoding: "utf8",
			timeout: (inputs.length + 1) * SCRIPT_SECONDS_PER_REPLY * 1000,
			windowsHide: true,
			maxBuffer: 64 * 1024 * 1024,
		},
	);
	const nothing = inputs.map(() => null);
	if (ran.status !== 0)
		return {
			marks: nothing,
			failed: `${name} failed: ${(ran.stderr || ran.error?.message || "no answer").trim().split("\n")[0]}`,
		};
	try {
		const answers = JSON.parse(ran.stdout) as unknown[];
		const read = inputs.map((_, at) => markOf(answers[at]));
		const failed = failedOf(
			name,
			read.filter((each): each is string => typeof each === "string"),
		);
		return {
			marks: read.map((each) => (typeof each === "string" ? null : each)),
			...(failed ? { failed } : {}),
		};
	} catch {
		return { marks: nothing, failed: `${name} answered no JSON` };
	}
}

// ── readers: how a reply is read, kept once ──────────────────────────────

/** Where a project's readers are: `readers/<name>.mjs` in its folder of the bench's home. */
export const readerFileOf = (recordsFolder: string, name: string): string =>
	join(recordsFolder, "readers", `${name}.mjs`);

/** Whether `--replies` names a reader of the project rather than a file of lines. */
export const isReader = (recordsFolder: string, typed: string): boolean =>
	/^[\w-]+$/.test(typed) && existsSync(readerFileOf(recordsFolder, typed));

/** A reader as a comparison records it: `reader:<name>@<hash>`, the hash its file's. */
export const readerRule = (recordsFolder: string, name: string): string =>
	`reader:${name}@${createHash("sha256")
		.update(readFileSync(readerFileOf(recordsFolder, name)))
		.digest("hex")
		.slice(0, 8)}`;

/** A recorded rule's reader name, when it is one. */
export const readerOfRule = (rule: string | undefined): string | undefined =>
	/^reader:([\w-]+)(?:@|$)/.exec(rule ?? "")?.[1];

/**
 * A reader on many raw replies, in its own process: each answer the text the judges read, or `{ leftOut: why }` for a
 * reply not to judge. What it could not read is said in `failed`, each such reply left out with that reason.
 */
export function runReader(
	recordsFolder: string,
	name: string,
	inputs: { reply: string; case: string }[],
	self: string[],
): { texts: (string | { leftOut: string })[]; failed?: string } {
	const ran = spawnSync(
		self[0] as string,
		[...self.slice(1), CHECK_VERB, readerFileOf(recordsFolder, name)],
		{
			input: JSON.stringify(
				inputs.map((each) => ({ ...each, sources: "", arg: "" })),
			),
			encoding: "utf8",
			timeout: (inputs.length + 1) * SCRIPT_SECONDS_PER_REPLY * 1000,
			windowsHide: true,
			maxBuffer: 64 * 1024 * 1024,
		},
	);
	const failedAll = (why: string) => ({
		texts: inputs.map(() => ({ leftOut: `reader ${name}: ${why}` })),
		failed: `reader ${name} ${why}`,
	});
	if (ran.status !== 0)
		return failedAll(
			`failed: ${(ran.stderr || ran.error?.message || "no answer").trim().split("\n")[0]}`,
		);
	let answers: unknown[];
	try {
		answers = JSON.parse(ran.stdout) as unknown[];
	} catch {
		return failedAll("answered no JSON");
	}
	const reasons: string[] = [];
	const texts = inputs.map((_, at) => {
		const answer = answers[at];
		if (typeof answer === "string") return answer;
		if (answer && typeof answer === "object" && "leftOut" in answer)
			return { leftOut: String((answer as { leftOut: unknown }).leftOut) };
		const why =
			answer && typeof answer === "object" && "error" in answer
				? `throws: ${String((answer as { error: unknown }).error)}`
				: `answered ${JSON.stringify(answer) ?? String(answer)}, expected a text or { leftOut }`;
		reasons.push(why);
		return { leftOut: `reader ${name} ${why}` };
	});
	const failed = failedOf(`reader ${name}`, reasons);
	return { texts, ...(failed ? { failed } : {}) };
}
