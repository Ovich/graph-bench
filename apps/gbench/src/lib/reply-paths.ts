// A try's reply read at a path (call-labs#D22, experiment D18): `response.content[0].text`, `usage.output_tokens`.
// The path is read as written; `response.text` is the one alias, the reply's text blocks joined, whatever their order.
// A path that finds nothing says why: a `response.content[<n>]…` path what that block is and where the text is, another
// `response.…` path what the response holds, a path outside `response.` and `usage.` that a try has no such field.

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
