import { expect, test } from "bun:test";
import { replyMissNote, replyValueAt, unrenderedOf } from "./reply-paths";

const thinkingFirst = {
	response: {
		content: [
			{ type: "thinking", thinking: "…" },
			{ type: "text", text: '{"questions":[]}' },
		],
	},
	usage: { output_tokens: 12 },
};
const toolOnly = {
	response: {
		content: [{ type: "tool_use", name: "answer", input: { questions: [] } }],
	},
	usage: { output_tokens: 9 },
};

test("a path is read as written", () => {
	expect(replyValueAt(thinkingFirst, "response.content[1].text")).toBe(
		'{"questions":[]}',
	);
	expect(replyValueAt(thinkingFirst, "usage.output_tokens")).toBe(12);
	expect(replyValueAt(toolOnly, "response.content[0].input.questions")).toEqual(
		[],
	);
});

test("content[0] a thinking block: null, and the note says where the text is", () => {
	expect(
		replyValueAt(thinkingFirst, "response.content[0].text"),
	).toBeUndefined();
	expect(replyMissNote(thinkingFirst, "response.content[0].text")).toBe(
		"content[0] is thinking; text is at content[1]; or read response.text",
	);
});

test("only a tool_use block: the note says there is no text", () => {
	expect(replyValueAt(toolOnly, "response.content[0].text")).toBeUndefined();
	expect(replyMissNote(toolOnly, "response.content[0].text")).toBe(
		"content[0] is tool_use; no text block",
	);
	expect(replyValueAt(toolOnly, "response.text")).toBeUndefined();
});

test("response.text joins the text blocks whatever their order", () => {
	expect(replyValueAt(thinkingFirst, "response.text")).toBe('{"questions":[]}');
});

test("no note for a path outside response.content", () => {
	expect(
		replyMissNote(thinkingFirst, "usage.cache_read_input_tokens"),
	).toBeUndefined();
});

test("a path a try cannot have says so; a missing response field names what the response holds", () => {
	expect(replyMissNote(thinkingFirst, "outcome")).toBe(
		"outcome: not in a try (a try holds response.* and usage.* only)",
	);
	expect(replyMissNote(thinkingFirst, "response.stop_reason")).toBe(
		"the response holds content",
	);
});

const textBlock = (text: string) => [
	{ address: "messages[0].content[4]", type: "text", text },
];

test("an unrendered value between delimiters is flagged, with its line", () => {
	expect(
		unrenderedOf(
			textBlock("intro\n<<<THE SECTION NOW>>> null <<<END THE SECTION NOW>>>"),
		),
	).toEqual([{ address: "messages[0].content[4]", value: "null", line: 2 }]);
	expect(unrenderedOf(textBlock("None"))[0]?.value).toBe("None");
	expect(unrenderedOf(textBlock("job: [object Object]"))[0]?.value).toBe(
		"[object Object]",
	);
});

test("prose naming null is not flagged", () => {
	expect(
		unrenderedOf(
			textBlock("It returns null when the list is empty, or None in Python."),
		),
	).toEqual([]);
	expect(unrenderedOf(textBlock("nullable fields stay"))).toEqual([]);
});

test("JSON values are data, never flagged: a document as text, key: null", () => {
	expect(
		unrenderedOf(
			textBlock(
				'<<<THE DRAFT>>>{"items":[{"text": null, "span": null},null],"note":"none"}',
			),
		),
	).toEqual([]);
	expect(unrenderedOf(textBlock("key: null"))).toEqual([]);
	expect(unrenderedOf(textBlock('[null, "a"]'))).toEqual([]);
});
