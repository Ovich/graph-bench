// A reply as the agent read it (call-labs#D22, #D26): the paths its `show v:<variant> --read` masked, read from each try.
import type { LabRead, LabTry } from "@graph-bench/contracts";
import { asContainer } from "../lib/read-json";

/** A reply in its own order: what it says, the JSON it holds, and each tool it calls with its input. */
export type ReplyPart = {
	/** The tool's name; absent for what the reply says itself. */
	tool?: string;
} & (
	| { text: string }
	/** An object or a list, and where in the response it is, when the agent can read it by a path. */
	| { value: object; path: string }
);

type ReplyBlock = {
	type?: string;
	text?: string;
	name?: string;
	input?: unknown;
};

export function replyPartsOf(shown: LabTry): ReplyPart[] {
	const content = (shown.response as { content?: ReplyBlock[] } | undefined)
		?.content;
	if (
		!Array.isArray(content) ||
		!content.some((block) => block.type?.endsWith("tool_use"))
	)
		return partsIn(
			shown.reply ?? "",
			`response.content[${Array.isArray(content) ? content.findIndex((block) => block.type === "text") : 0}].text`,
		);
	return content.flatMap((block, at): ReplyPart[] => {
		if (block.type === "text" && block.text)
			return partsIn(block.text, `response.content[${at}].text`);
		if (!block.type?.endsWith("tool_use")) return [];
		const tool = block.name ?? "";
		return isContainer(block.input)
			? [{ tool, value: block.input, path: `response.content[${at}].input` }]
			: [{ tool, text: JSON.stringify(block.input) ?? "" }];
	});
}

const isContainer = (value: unknown): value is object =>
	value !== null && typeof value === "object";

const FENCED = /^```json[ \t]*\r?\n([\s\S]*?)\r?\n?^```[ \t]*$/gim;

/** A text as its words and the JSON in it: all of it, or what stands in a ```json fence. What does not parse is text. */
function partsIn(text: string, path: string): ReplyPart[] {
	const whole = asContainer(text);
	if (isContainer(whole)) return [{ value: whole, path }];
	const parts: ReplyPart[] = [];
	let from = 0;
	const say = (words: string) => {
		if (words.trim()) parts.push({ text: words.trim() });
	};
	for (const fence of text.matchAll(FENCED)) {
		const value = asContainer(fence[1] ?? "");
		if (!isContainer(value)) continue;
		say(text.slice(from, fence.index));
		// in the text, where no path leads
		parts.push({ value, path: "" });
		from = fence.index + fence[0].length;
	}
	if (parts.length === 0) return [{ text }];
	say(text.slice(from));
	return parts;
}

/** A value's keys and texts, as they read. */
const wordsIn = (value: unknown): string =>
	isContainer(value)
		? Object.entries(value)
				.map(([key, held]) =>
					Array.isArray(value) ? wordsIn(held) : `${key}\n${wordsIn(held)}`,
				)
				.join("\n")
		: String(value);

/** The same as one text: what is searched. */
export const replyWordsOf = (shown: LabTry): string =>
	wordsOfParts(replyPartsOf(shown));

const wordsOfParts = (parts: ReplyPart[]): string =>
	parts
		.map((part) =>
			[
				...(part.tool ? [part.tool] : []),
				"text" in part ? part.text : wordsIn(part.value),
			].join("\n"),
		)
		.join("\n");

/** The paths read of a variant, each once, in the order first read. */
export function readPathsOf(reads: LabRead[], variant: string): string[] {
	return [
		...new Set(
			reads
				.filter((read) => read.variant === variant)
				.flatMap((read) => read.paths),
		),
	];
}

/** `response.content[0].text` (or `content[0].text`) in a try's response JSON; a string that holds JSON is read into. */
function valueAtPath(response: unknown, path: string): unknown {
	const steps = path
		.replace(/^response\.?/, "")
		.split(/\.|\[(\d+)\]/)
		.filter((step) => step !== undefined && step !== "");
	let value: unknown = response;
	for (const step of steps) {
		if (typeof value === "string") value = parsedOrSelf(value);
		if (value === null || typeof value !== "object") return undefined;
		value = (value as Record<string, unknown>)[step];
	}
	return value;
}

function parsedOrSelf(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return text;
	}
}

const NOTHING = "(nothing there)";

/** What the agent read of a reply: each path's value, by the path's end where several were read. */
export function partsRead(shown: LabTry, paths: string[]): ReplyPart[] {
	const [only] = paths;
	if (only !== undefined && paths.length === 1) {
		// the CLI's one alias: the whole answer, whatever its blocks
		if (only === "response.text") return replyPartsOf(shown);
		const value = valueAtPath(shown.response, only);
		if (isContainer(value)) return [{ value, path: only }];
		return value === undefined
			? [{ text: NOTHING }]
			: partsIn(String(value), only);
	}
	const read = paths.map((path): [string, unknown] => [
		shortPathOf(path),
		(path === "response.text"
			? replyWordsOf(shown)
			: valueAtPath(shown.response, path)) ?? NOTHING,
	]);
	return [{ value: Object.fromEntries(read), path: "" }];
}

/** `response.content[0].text.day` as `day`. */
const shortPathOf = (path: string): string =>
	path.replace(/^(response\.)?(content\[\d+\]\.text\.?)?/, "") || path;
