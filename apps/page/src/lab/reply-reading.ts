// A reply as the agent read it (call-labs#D22, #D26): the paths its `show v:<variant> --read` masked, read from each try.
import type { LabRead, LabTry } from "@graph-bench/contracts";

/** A reply in its own order: what it says, and each tool it calls with the input it gives it. */
export interface ReplyPart {
	/** The tool's name; absent for text. */
	tool?: string;
	text: string;
}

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
		return [{ text: shown.reply ?? "" }];
	return content.flatMap((block) =>
		block.type?.endsWith("tool_use")
			? [{ tool: block.name ?? "", text: inputWordsOf(block.input) }]
			: block.type === "text" && block.text
				? [{ text: block.text }]
				: [],
	);
}

/** An input as it reads: a name and its value on a line, a text as it is, never in quotes or with its breaks escaped. */
function inputWordsOf(input: unknown): string {
	if (input === null || typeof input !== "object" || Array.isArray(input))
		return wordsOf(input);
	return Object.entries(input)
		.map(([name, value]) => `${name}: ${wordsOf(value)}`)
		.join("\n");
}

function wordsOf(value: unknown): string {
	if (typeof value === "string") return value;
	if (
		Array.isArray(value) &&
		value.length > 0 &&
		value.every((each) => typeof each === "string")
	)
		return value.map((each) => `\n- ${each}`).join("");
	return JSON.stringify(value, null, 1) ?? "";
}

/** The same as one text: what is searched. */
export const replyWordsOf = (shown: LabTry): string =>
	replyPartsOf(shown)
		.map(({ tool, text }) => (tool ? `${tool}\n${text}` : text))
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

/** What the agent read of a reply: each path's value, named by the path's end where that is enough. */
export function asRead(shown: LabTry, paths: string[]): string {
	return paths
		.map((path) => {
			// the CLI's one alias: the whole answer, whatever its blocks
			const value =
				path === "response.text"
					? replyWordsOf(shown)
					: valueAtPath(shown.response, path);
			const words =
				value === undefined
					? "(nothing there)"
					: typeof value === "string"
						? value
						: JSON.stringify(value, null, 1);
			return paths.length > 1 ? `${shortPathOf(path)}: ${words}` : words;
		})
		.join("\n");
}

/** `response.content[0].text.day` as `day`. */
const shortPathOf = (path: string): string =>
	path.replace(/^(response\.)?(content\[\d+\]\.text\.?)?/, "") || path;
