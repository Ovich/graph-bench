// A try's reply as a reader reads it: the answer's text, pretty when it is JSON, then each tool call's name and input.
import { replyValueAt, structuredOf } from "../lib/reply-paths";
import type { TryRecord } from "../records";
import { answerText } from "./lab-sending";

type ReplyBlock = { type?: string; name?: unknown; input?: unknown };

/**
 * The answer alone, its text pretty when it is JSON, then each tool call's name and input, in the reply's order: never
 * the response, which carries the model and the usage, nor a call's id or the thinking.
 */
export function replyTextOf(held: TryRecord): string {
	const content = (held.response as { content?: ReplyBlock[] } | null)?.content;
	if (
		Array.isArray(content) &&
		content.some((block) => block.type === "tool_use")
	)
		return content
			.map((block) =>
				block.type === "tool_use"
					? answerText({
							content: [
								{ type: block.type, name: block.name, input: block.input },
							],
						})
					: replyTextOf({ ...held, response: { content: [block] } }),
			)
			.filter(Boolean)
			.join("\n");
	const text = structuredOf(
		replyValueAt(
			{ response: held.response, usage: held.usage },
			"response.text",
		),
	);
	if (typeof text === "string") return text;
	return text == null
		? answerText(held.response)
		: JSON.stringify(text, null, 2);
}
