// A programmatic criterion's check (node-replay §3 compare): a built-in or a file of the project's `checks/` folder, run on
// each sample; pass or fail with why, or nothing when it has nothing to read (never a pass). A file declares the nodes it
// reads (`export const nodes = ["n"] | "*"`) and receives `{ nodes, sources, arg }`; a built-in reads the text of the
// node its `--node` names, else of the criterion's nodes.
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
	type NodesWanted,
	nodesIn,
	probeScript,
	runScript,
} from "../lib/check-scripts";
import { checksFolderOf, type SampleRecord } from "../records";
import { nodeOutputText, outputText } from "./sample-reading";

export interface CheckMark {
	pass: boolean;
	why?: string;
}

/** A check as the rubric names it: `words 45-65 --node draft` is the built-in `words`, its argument, its node. */
export function checkParts(check: string): {
	name: string;
	arg: string;
	node?: string;
} {
	const [name = "", ...rest] = check.trim().split(/\s+/);
	const at = rest.indexOf("--node");
	const node = at >= 0 ? rest[at + 1] : undefined;
	const arg = (at >= 0 ? [...rest.slice(0, at), ...rest.slice(at + 2)] : rest)
		.join(" ")
		.trim();
	return { name, arg, ...(node ? { node } : {}) };
}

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

/** `ignore <regex>`: numbers it matches (with up to 3 words after) are skipped. */
function ignoreOf(arg: string): RegExp | undefined | string {
	if (!arg.trim()) return undefined;
	const ignore = /^ignore\s+(.+)$/.exec(arg.trim());
	if (!ignore?.[1])
		return "numbers-in-sources takes nothing, or ignore <regex>";
	try {
		return new RegExp(ignore[1]);
	} catch (error) {
		return `numbers-in-sources ignore ${ignore[1]}: not a regex: ${(error as Error).message}`;
	}
}

const NUMBER = /\d+(?:[.,]\d+)*/g;
const digitsOf = (number: string) => number.replace(/[.,](?=\d{3}\b)/g, "");
const withWordsAfter = (text: string, match: RegExpMatchArray): string => {
	const after = text.slice((match.index ?? 0) + match[0].length);
	return `${match[0]}${/^(?:[^\S\n]*[^\s\d]+){0,3}/u.exec(after)?.[0] ?? ""}`;
};

interface BuiltInInput {
	text: string;
	sources: string;
	arg: string;
}

/** The bench's own checks: each says what is wrong with its argument, and marks one sample's text. */
const BUILT_IN: Record<
	string,
	{
		argError: (arg: string) => string | undefined;
		mark: (input: BuiltInInput) => CheckMark | null;
	}
> = {
	words: {
		argError: (arg) =>
			wordRange(arg)
				? undefined
				: "words takes a range: 45-65, 45- or -65, or one number for at most it",
		mark: ({ text, arg }) => {
			const { min, max } = wordRange(arg) ?? {};
			const count = wordsIn(text);
			const pass =
				(min === undefined || count >= min) &&
				(max === undefined || count <= max);
			return { pass, why: `${count} words, ${arg} asked` };
		},
	},
	"numbers-in-sources": {
		argError: (arg) => {
			const ignore = ignoreOf(arg);
			return typeof ignore === "string" ? ignore : undefined;
		},
		mark: ({ text, sources, arg }) => {
			if (!sources.trim()) return null;
			const ignore = ignoreOf(arg);
			const skipped = ignore instanceof RegExp ? ignore : undefined;
			const found = new Set((sources.match(NUMBER) ?? []).map(digitsOf));
			const missing = [
				...new Set(
					[...text.matchAll(NUMBER)]
						.filter(
							(match) =>
								!skipped?.test(withWordsAfter(text, match)) &&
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

export const BUILT_IN_CHECKS = Object.keys(BUILT_IN);

/** Where the project's own checks are: its folder in the bench's home. */
const checkFileOf = (recordsFolder: string, name: string): string =>
	join(checksFolderOf(recordsFolder), `${name}.mjs`);

/** What is wrong with a check the rubric names, in this project, or nothing. */
export function checkError(
	recordsFolder: string,
	check: string,
): string | undefined {
	const { name, arg } = checkParts(check);
	const builtIn = BUILT_IN[name];
	if (builtIn) return builtIn.argError(arg);
	if (!/^[\w-]+$/.test(name))
		return `check ${name}: a built-in or a file's name`;
	const file = checkFileOf(recordsFolder, name);
	return existsSync(file)
		? undefined
		: `check ${name}: no ${file}; the built-ins are ${BUILT_IN_CHECKS.join(", ")}`;
}

const isNodesDeclared = (nodes: unknown): boolean =>
	nodes === "*" ||
	(Array.isArray(nodes) &&
		nodes.length > 0 &&
		nodes.every((node) => typeof node === "string" && node !== ""));

/**
 * What is wrong with a check, as the rubric step reads it (SH-1): `checkError`'s, then a file's own: it loads, its default
 * export answers, it declares the nodes it reads (`export const nodes = ["n"] | "*"`).
 */
export function rubricCheckFault(
	recordsFolder: string,
	check: string,
	self: readonly string[],
): string | undefined {
	const wrong = checkError(recordsFolder, check);
	const { name } = checkParts(check);
	if (wrong || BUILT_IN[name]) return wrong;
	const probed = probeScript(checkFileOf(recordsFolder, name), self);
	if ("failed" in probed) return `check ${name}: ${probed.failed}`;
	if (!probed.answers)
		return `check ${name}: its default export is not a function ({ nodes, sources, arg }) => ({ pass, why })`;
	return isNodesDeclared(probed.nodes)
		? undefined
		: `check ${name}: declares no nodes: export const nodes = ["<node>", …] or "*"`;
}

/** A script's answer as a mark; null for nothing to read, a throw or another shape (said in `failed`). */
function markOf(answer: unknown): CheckMark | null | string {
	if (answer === null) return null;
	if (answer && typeof answer === "object" && "error" in answer)
		return `throws: ${String((answer as { error: unknown }).error)}`;
	const { pass, why } = (answer ?? {}) as { pass?: unknown; why?: unknown };
	if (typeof pass !== "boolean")
		return `answered ${JSON.stringify(answer) ?? String(answer)}, expected { pass, why }`;
	return { pass, ...(typeof why === "string" && why ? { why } : {}) };
}

/** One check on the samples, by sample id: a mark or null; and why the script failed, when it did. */
export function marksOf(
	samples: readonly SampleRecord[],
	check: string,
	wanted: NodesWanted,
	scripts: { recordsFolder: string; self: readonly string[] },
): { marks: Map<string, CheckMark | null>; failed?: string } {
	const { name, arg, node } = checkParts(check);
	const builtIn = BUILT_IN[name];
	if (builtIn) {
		const read = node ? [node] : wanted;
		return {
			marks: new Map(
				samples.map((sample) => [
					sample.id,
					builtIn.mark({
						text: nodesIn(sample.nodes, read)
							.map(({ output }) => nodeOutputText(output))
							.join("\n\n"),
						sources: outputText(sample.sources ?? ""),
						arg,
					}),
				]),
			),
		};
	}
	const ran = runScript(
		checkFileOf(scripts.recordsFolder, name),
		samples.map(({ nodes, sources }) => ({ nodes, sources, arg, wanted })),
		scripts.self,
	);
	if ("failed" in ran)
		return {
			marks: new Map(samples.map((sample) => [sample.id, null])),
			failed: `${name} ${ran.failed}`,
		};
	const read = samples.map((sample, at) => ({
		id: sample.id,
		mark: markOf(ran.answers[at]),
	}));
	const reasons = read.flatMap(({ mark }) =>
		typeof mark === "string" ? [mark] : [],
	);
	return {
		marks: new Map(
			read.map(({ id, mark }) => [id, typeof mark === "string" ? null : mark]),
		),
		...(reasons.length
			? { failed: `${name} ${reasons[0]} (${reasons.length} samples)` }
			: {}),
	};
}
