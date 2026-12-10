// A try's reply read at a path (call-labs#D22, experiment D18): `response.content[0].text`, `usage.output_tokens`.
// The path is read as written; `response.text` is the one alias, the reply's text blocks joined, whatever their order.
// A `response.content[<n>]…` path that finds nothing says what that block is and where the text is instead.

interface Reply {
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

/** Why `response.content[<n>]…` found nothing: `content[0] is thinking; text is at content[1]`, else undefined. */
export function replyMissNote(reply: Reply, path: string): string | undefined {
	const index = /^response\.content\[(\d+)\]/.exec(path)?.[1];
	if (index === undefined) return undefined;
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
