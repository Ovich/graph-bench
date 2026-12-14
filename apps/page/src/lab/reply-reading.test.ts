// A reply in its own order: its words, and each tool it calls with an input that reads.
import { expect, test } from "bun:test";
import type { LabTry } from "@graph-bench/contracts";
import { asRead, replyPartsOf, replyWordsOf } from "./reply-reading";

const tried = (content: unknown[], reply = ""): LabTry =>
	({
		address: "v:a/t:1",
		n: 1,
		kind: "try",
		status: "answered",
		cost: null,
		reply,
		response: { content },
	}) as LabTry;
const call = {
	type: "tool_use",
	id: "toolu_1",
	name: "record_answer",
	input: {
		verdict: "a",
		why: 'says "no"\nand stops',
		dates: ["Sat", "Sun"],
		score: { form: 2 },
	},
	caller: { type: "direct" },
};

test("a tool call is its name and its input, no id, no caller, no escaped breaks", () => {
	const [part] = replyPartsOf(tried([call], "[tool_use {…}]"));
	expect(part).toEqual({
		tool: "record_answer",
		text: 'verdict: a\nwhy: says "no"\nand stops\ndates: \n- Sat\n- Sun\nscore: {\n "form": 2\n}',
	});
});

test("a mixed reply keeps its order; thinking is not in it", () => {
	const mixed = tried([
		{ type: "thinking", thinking: "hm" },
		{ type: "text", text: "First." },
		call,
		{ type: "text", text: "Last." },
	]);
	expect(replyPartsOf(mixed).map((part) => part.tool ?? part.text)).toEqual([
		"First.",
		"record_answer",
		"Last.",
	]);
	expect(replyWordsOf(mixed)).toContain("record_answer\nverdict: a");
	expect(asRead(mixed, ["response.text"])).not.toContain("toolu_1");
});

test("a reply with no tool call is its text as the bench gives it", () => {
	const plain = tried([{ type: "text", text: "Hello" }], "Hello");
	expect(replyPartsOf(plain)).toEqual([{ text: "Hello" }]);
});
