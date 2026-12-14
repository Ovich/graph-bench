// A try's reply read at a path (call-labs#D22, experiment D18): `response.content[0].text`, `usage.output_tokens`.
// The path is read as written; `response.text` is the one alias, the reply's text blocks joined, whatever their order.
// A path that finds nothing says why: a `response.content[<n>]…` path what that block is and where the text is, another
// `response.…` path what the response holds, a path outside `response.` and `usage.` that a try has no such field.

export interface Reply {
	response: unknown;
	usage: unknown;
}

type Block = { type?: unknown; text?: unknown };

const blocksOf = (response: unknown): Block[] => {
	const content = (response as { content?: unknown } | null)?.content;
	return Array.isArray(content) ? (content as Block[]) : [];
};

/** The value at `path` in a try's reply, or undefined when nothing is there. */
export function replyValueAt(reply: Reply, path: string): unknown {
	if (path === "response.text") {
		const texts = blocksOf(reply.response).filter(
			(block) => block.type === "text" && typeof block.text === "string",
		);
		return texts.length
			? texts.map((block) => block.text).join("\n")
			: undefined;
	}
	return path
		.replace(/\[(\d+)\]/g, ".$1")
		.split(".")
		.filter(Boolean)
		.reduce<unknown>(
			(held, key) =>
				held && typeof held === "object"
					? (held as Record<string, unknown>)[key]
					: undefined,
			reply,
		);
}

/** Why `path` found nothing in a try's reply, or undefined for a `usage.…` path (a usage field the reply has not). */
export function replyMissNote(reply: Reply, path: string): string | undefined {
	const field = path.split(/[.[]/)[0];
	if (field !== "response" && field !== "usage")
		return `${field}: not in a try (a try holds response.* and usage.* only)`;
	if (field === "usage") return undefined;
	const index = /^response\.content\[(\d+)\]/.exec(path)?.[1];
	if (index === undefined) {
		const keys = Object.keys((reply.response as object | null) ?? {});
		return `the response holds ${keys.length ? keys.join(", ") : "nothing"}`;
	}
	const blocks = blocksOf(reply.response);
	const at = blocks[Number(index)];
	const texts = blocks
		.map((block, n) => (block.type === "text" ? n : -1))
		.filter((n) => n >= 0);
	const here = at
		? `content[${index}] is ${String(at.type)}`
		: `no content[${index}]`;
	const there = texts.length
		? `text is at ${texts.map((n) => `content[${n}]`).join(", ")}; or read response.text`
		: "no text block";
	return `${here}; ${there}`;
}

/** A call's shown reply blocks as a try's reply, so one reader serves both; a `json` block is the answer's text. */
export function replyOfBlocks(
	blocks: { type: string; text: string }[],
	usage: unknown,
): Reply {
	return {
		response: {
			content: blocks.map((block) => ({
				type: block.type === "json" ? "text" : block.type,
				text: block.text,
			})),
		},
		usage,
	};
}

/** A text that parses as a JSON object or list (a structured answer) is read as that value, else kept as text. */
export function structuredOf(value: unknown): unknown {
	if (typeof value !== "string" || !/^\s*[[{]/.test(value)) return value;
	try {
		return JSON.parse(value);
	} catch {
		return value;
	}
}

/** The blocks sent empty: a text with no text, a JSON value `null` or `{}` (exp-reading#1249). */
const emptyBlocksOf = (
	blocks: { address: string; type: string; text: string }[],
): string[] =>
	blocks
		.filter((block) =>
			block.type === "json"
				? ["null", "{}"].includes(block.text.trim())
				: block.type === "text" && block.text === "",
		)
		.map((block) => block.address);

/** A value a template printed in place of its content: `null`, `undefined`, `None`, `NaN` or `[object Object]`,
 * alone on its line or set off by non-word characters on both sides (`>>> null <<<`), never inside prose. A JSON
 * value is never flagged: a token after `:`, `[` or `,`, or before `,`, `}` or `]`, is data (`"text": null`,
 * `key: null`); only `[object Object]`, never valid data, is flagged there too. */
const UNRENDERED =
	/(?:^|[^\w\s])(\s*)(null|undefined|None|NaN|\[object Object\])\s*(?=[^\w\s]|$)/g;
const JSON_BEFORE = /[:[,]\s*$/;
const JSON_AFTER = /^\s*[,}\]]/;

const unrenderedIn = (text: string): string | undefined => {
	for (const match of text.matchAll(UNRENDERED)) {
		const value = match[2] as string;
		const start = (match.index ?? 0) + match[0].indexOf(value);
		const isData =
			JSON_BEFORE.test(text.slice(0, start)) ||
			JSON_AFTER.test(text.slice(start + value.length));
		if (!isData || value === "[object Object]") return value;
	}
	return undefined;
};

export const unrenderedOf = (
	blocks: { address: string; type: string; text: string }[],
): { address: string; value: string; line: number }[] =>
	blocks.flatMap((block) =>
		block.type !== "text"
			? []
			: block.text.split("\n").flatMap((text, index) => {
					const found = unrenderedIn(text);
					return found
						? [{ address: block.address, value: found, line: index + 1 }]
						: [];
				}),
	);

/** A call's block notes (exp-reading#1249): its empty blocks and unrendered values, their lines, the header count. */
export function blockNotesOf(
	blocks: { address: string; type: string; text: string }[],
) {
	const emptyBlocks = emptyBlocksOf(blocks);
	const unrendered = unrenderedOf(blocks);
	const count = new Set([
		...emptyBlocks,
		...unrendered.map((each) => each.address),
	]).size;
	return {
		emptyBlocks,
		unrendered,
		header: count
			? [
					`${count} block${count === 1 ? "" : "s"} with an empty or unrendered value`,
				]
			: [],
		lines: [
			...emptyBlocks.map((block) => `block ${block} is empty`),
			...unrendered.map(
				(each) =>
					`block ${each.address}: unrendered value \`${each.value}\` (line ${each.line})`,
			),
		],
	};
}

/** The answer as text: its text blocks, each tool call as its JSON. */
export const answerText = (response: unknown): string => {
	const content = (response as { content?: { type?: string; text?: string }[] })
		?.content;
	return Array.isArray(content)
		? content
				.map((block) =>
					block.type === "text"
						? (block.text ?? "")
						: block.type === "tool_use"
							? `[tool_use ${JSON.stringify(block)}]`
							: "",
				)
				.join("")
		: "";
};
