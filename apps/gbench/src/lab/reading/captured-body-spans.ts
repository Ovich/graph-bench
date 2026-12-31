// A captured request's blocks as spans of its own bytes (capture-hook#D9, call-labs#D3, #D11): a lab from a captured call
// keeps the bytes the hook caught exactly, and finds each block's place in them by reading the JSON as written (any
// whitespace, any key order), so a send splices only what the agent changed and every other byte stays the same byte.
import type { Span } from "@graph-bench/langgraph";
import { JsonBytes, type Located } from "./json-bytes";

function spansOfContent(
	json: JsonBytes,
	content: Located,
	address: string,
	role: Span["role"],
): Span[] {
	if (json.isString(content))
		return [
			{
				address: `${address}[0]`,
				role,
				type: "text",
				...content,
				wasString: true,
			},
		];
	return json.elements(content).flatMap((block, index): Span[] => {
		const members = json.members(block);
		const type = members.find((member) => member.key === "type");
		const blockType = type ? String(json.valueOf(type.value)) : "";
		const where = { address: `${address}[${index}]`, role, type: blockType };
		const text = members.find((member) => member.key === "text");
		return blockType === "text" && text && json.isString(text.value)
			? [{ ...where, ...text.value, wasString: false }]
			: [{ ...where, ...block, wasString: false }];
	});
}

/** Each block of the body's `system` and `messages`, addressed as a lab's files are, with its bytes' range. */
export function spansOfBody(body: Buffer): Span[] {
	const json = new JsonBytes(body);
	const members = json.members(json.root());
	const system = members.find((member) => member.key === "system");
	const messages = members.find((member) => member.key === "messages");
	return [
		...(system ? spansOfContent(json, system.value, "system", "system") : []),
		...(messages
			? json.elements(messages.value).flatMap((message, index) => {
					const fields = json.members(message);
					const role = fields.find((field) => field.key === "role");
					const content = fields.find((field) => field.key === "content");
					return content
						? spansOfContent(
								json,
								content.value,
								`messages[${index}].content`,
								role && json.valueOf(role.value) === "assistant"
									? "assistant"
									: "user",
							)
						: [];
				})
			: []),
	];
}
