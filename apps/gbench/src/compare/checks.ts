// A programmatic criterion's check (node-replay §3 compare): a built-in or a file of the project, run on
// each sample; pass, fail or a share ("8 of 11 right") with why, or nothing when it has nothing to read (never a pass). A
// file declares the nodes it reads (`export const nodes = ["n"] | "*"`) and receives `{ nodes, sources, arg, reference, store }`,
// the case's reference when the experiment has any, a whole graph's run's store (a StoreView, store-capture §5); a
// built-in reads the text of the criterion's nodes.
import { existsSync, readFileSync } from "node:fs";
import { checkParts, wordRange } from "@graph-bench/contracts";
import { nodesIn, probeScript, runScript } from "../lib/check-scripts";
import {
	isScriptPath,
	type SampleRecord,
	type ScriptPlaces,
	scriptFileOf,
} from "../records";
import { nodeOutputText, outputText } from "./sample-reading";

export interface CheckMark {
	/** 1 passed, 0 failed, a share between. */
	value: number;
	why?: string;
}

/** A share as a check's why begins with it: `8 of 11 right`. */
const shareWords = (right: number, of: number) => `${right} of ${of} right`;

/** How many were right, of how many, where a check gave a share. */
export function shareOf(why = ""): { right: number; of: number } | undefined {
	const [, right, of] = /^(\d+) of (\d+) right\b/.exec(why) ?? [];
	return right && of ? { right: Number(right), of: Number(of) } : undefined;
}

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;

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
			return { value: Number(pass), why: `${count} words, ${arg} asked` };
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
				? { value: 0, why: `not in the sources: ${missing.join(", ")}` }
				: { value: 1 };
		},
	},
};

export const BUILT_IN_CHECKS = Object.keys(BUILT_IN);

export const isBuiltIn = (check: string): boolean =>
	BUILT_IN[checkParts(check).name] !== undefined;

/** The file of a check that is none of the bench's own. */
export const checkFileOf = (
	places: ScriptPlaces,
	check: string,
): string | undefined => {
	const { name } = checkParts(check);
	return BUILT_IN[name] ? undefined : scriptFileOf(places, "checks", name);
};

/** What is wrong with a check a question names, in this project, or nothing. */
export function checkError(
	places: ScriptPlaces,
	check: string,
): string | undefined {
	const { name, arg } = checkParts(check);
	const builtIn = BUILT_IN[name];
	if (builtIn) return builtIn.argError(arg);
	const file = checkFileOf(places, check) as string;
	if (existsSync(file)) return undefined;
	return isScriptPath(name)
		? `check ${name}: no file ${file}`
		: `check ${name}: none of the bench's, which are ${BUILT_IN_CHECKS.join(", ")}; one of your own is named by its file beside this one, ./checks/${name}.mjs`;
}

/** Whether a check reads what the case should hold: a file of the project's whose text names its `reference`. */
export function readsReferences(places: ScriptPlaces, check: string): boolean {
	const file = checkFileOf(places, check);
	return (
		file !== undefined &&
		existsSync(file) &&
		/\breference\b/.test(readFileSync(file, "utf8"))
	);
}

const isNodesDeclared = (nodes: unknown): boolean =>
	nodes === "*" ||
	(Array.isArray(nodes) &&
		nodes.length > 0 &&
		nodes.every((node) => typeof node === "string" && node !== ""));

/**
 * What is wrong with a check, read with the file that names it (SH-1): `checkError`'s, then a file's own: it loads, its default
 * export answers, it declares the nodes it reads (`export const nodes = ["n"] | "*"`).
 */
export function rubricCheckFault(
	places: ScriptPlaces,
	check: string,
	self: readonly string[],
): string | undefined {
	const wrong = checkError(places, check);
	const { name } = checkParts(check);
	const file = checkFileOf(places, check);
	if (wrong || !file) return wrong;
	const probed = probeScript(file, self);
	if ("failed" in probed) return `check ${name}: ${probed.failed}`;
	if (!probed.answers)
		return `check ${name}: its default export is not a function ({ nodes, sources, arg, reference }) => ({ pass, why }) or ({ right, of, why })`;
	return isNodesDeclared(probed.nodes)
		? undefined
		: `check ${name}: declares no nodes: export const nodes = ["<node>", …] or "*"`;
}

const isCount = (value: unknown): value is number =>
	Number.isInteger(value) && (value as number) >= 0;

/** A script's answer as a mark; null for nothing to read, a throw or another shape (said in `failed`). */
function markOf(answer: unknown): CheckMark | null | string {
	if (answer === null) return null;
	if (answer && typeof answer === "object" && "error" in answer)
		return `throws: ${String((answer as { error: unknown }).error)}`;
	const { pass, right, of, why } = (answer ?? {}) as Record<string, unknown>;
	const said = typeof why === "string" && why ? why : undefined;
	if (isCount(right) && isCount(of) && right <= of)
		return of
			? {
					value: right / of,
					why: [shareWords(right, of), said].filter(Boolean).join(": "),
				}
			: null;
	if (typeof pass !== "boolean")
		return `answered ${JSON.stringify(answer) ?? String(answer)}, expected { pass, why } or { right, of, why }`;
	return { value: Number(pass), ...(said ? { why: said } : {}) };
}

/** One check on the samples, by sample id: a mark, null with nothing to read, or how it broke on it; `failed`: the script itself. */
export function marksOf(
	samples: readonly SampleRecord[],
	check: string,
	wanted: string[],
	scripts: ScriptPlaces & {
		self: readonly string[];
		references?: Record<string, unknown>;
	},
): { marks: Map<string, CheckMark | null | string>; failed?: string } {
	const { name, arg } = checkParts(check);
	const builtIn = BUILT_IN[name];
	if (builtIn)
		return {
			marks: new Map(
				samples.map((sample) => {
					const text = nodesIn(sample.nodes, wanted)
						.map(({ output }) => nodeOutputText(output))
						.join("\n\n");
					const sources = outputText(sample.sources ?? "");
					return [sample.id, builtIn.mark({ text, sources, arg })];
				}),
			),
		};
	const ran = runScript(
		scriptFileOf(scripts, "checks", name),
		samples.map(({ nodes, sources, caseName, store }) => ({
			nodes,
			sources,
			arg,
			wanted,
			reference: scripts.references?.[caseName],
			...(store ? { store } : {}),
		})),
		scripts.self,
	);
	if ("failed" in ran)
		return {
			marks: new Map(samples.map((sample) => [sample.id, null])),
			failed: `${name} ${ran.failed}`,
		};
	return {
		marks: new Map(
			samples.map((sample, at) => {
				const mark = markOf(ran.answers[at]);
				return [sample.id, typeof mark === "string" ? `${name} ${mark}` : mark];
			}),
		),
	};
}
