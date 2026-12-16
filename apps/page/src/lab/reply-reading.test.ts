// A reply in its own order: its words, and each tool it calls with an input that reads.
import { expect, test } from "bun:test";
import type { LabTry } from "@graph-bench/contracts";
import { partsRead, replyPartsOf, replyWordsOf } from "./reply-reading";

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

test("a tool call is its name and its input as JSON, no id, no caller", () => {
	expect(replyPartsOf(tried([call], "[tool_use {…}]"))).toEqual([
		{
			tool: "record_answer",
			value: call.input,
			path: "response.content[0].input",
		},
	]);
});

test("a mixed reply keeps its order; thinking is not in it", () => {
	const mixed = tried([
		{ type: "thinking", thinking: "hm" },
		{ type: "text", text: "First." },
		call,
		{ type: "text", text: "Last." },
	]);
	expect(
		replyPartsOf(mixed).map(
			(part) => part.tool ?? ("text" in part && part.text),
		),
	).toEqual(["First.", "record_answer", "Last."]);
	expect(replyWordsOf(mixed)).toContain("record_answer\nverdict\na");
	expect(replyWordsOf(mixed)).toContain('says "no"\nand stops');
	expect(partsRead(mixed, ["response.text"])).toEqual(replyPartsOf(mixed));
	expect(replyWordsOf(mixed)).not.toContain("toolu_1");
});

const said = (text: string) =>
	replyPartsOf(tried([{ type: "text", text }], text));

test("a reply that is JSON, whole or in a fence, is its value; the words around a fence stay words", () => {
	const value = { day: "Sat", stops: ["harbour"] };
	const json = JSON.stringify(value, null, 2);
	expect(said(` ${json}\n`)).toEqual([
		{ value, path: "response.content[0].text" },
	]);
	expect(
		said(`Here it is:\n\n\`\`\`json\n${json}\n\`\`\`\n\nShall I go on?`),
	).toEqual([
		{ text: "Here it is:" },
		{ value, path: "" },
		{ text: "Shall I go on?" },
	]);
});

test.each([
	["words", "Hello"],
	["a number", "42"],
	["broken JSON", '{"day": "Sat", "stops": ['],
	["words with braces", "Use {name} in the title."],
	["JSON after words, in no fence", 'So: {"day": "Sat"}'],
	["a broken fence", '```json\n{"day": \n```'],
	["another language's fence", "```js\n[1]\n```"],
])("what only looks like JSON stays text: %s", (_, text) => {
	expect(said(text)).toEqual([{ text }]);
});

test("as the agent read it: one path's value, or each by its name", () => {
	const shown = tried([
		{ type: "text", text: '{"day":"Sat","stops":["harbour"]}' },
	]);
	const at = "response.content[0].text";
	expect(partsRead(shown, [`${at}.stops`])).toEqual([
		{ value: ["harbour"], path: `${at}.stops` },
	]);
	expect(partsRead(shown, [`${at}.day`])).toEqual([{ text: "Sat" }]);
	expect(partsRead(shown, [`${at}.none`])).toEqual([
		{ text: "(nothing there)" },
	]);
	expect(partsRead(shown, [`${at}.day`, `${at}.stops`, `${at}.none`])).toEqual([
		{
			value: { day: "Sat", stops: ["harbour"], none: "(nothing there)" },
			path: "",
		},
	]);
});
