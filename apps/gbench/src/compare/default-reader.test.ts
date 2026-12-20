// The default reader (node-replay#D18): a node's output holding messages reads as its last AI message's text, JS and
// Python serializations alike; a dict state's output as pretty JSON; several nodes each under `### <node>`.
import { expect, test } from "bun:test";
import { nodeOutputText } from "./sample-reading";

test("messages state: the last AI message's text, whichever way the server serialized it", () => {
	const js = {
		messages: [
			{ type: "human", content: "hi" },
			{ type: "ai", content: "first" },
			{
				type: "ai",
				content: [
					{ type: "text", text: "last " },
					{ type: "text", text: "one" },
				],
			},
		],
	};
	expect(nodeOutputText(js)).toBe("last one");
	const python = {
		messages: [
			{
				lc: 1,
				type: "constructor",
				id: ["langchain_core", "messages", "AIMessage"],
				kwargs: { content: "from python", type: "ai" },
			},
		],
	};
	expect(nodeOutputText(python)).toBe("from python");
});

test("an AI message that only calls tools reads as its calls; messages under any key count", () => {
	const output = {
		history: [
			{
				type: "ai",
				content: "",
				tool_calls: [{ name: "search", args: { q: "x" }, id: "t1" }],
			},
		],
	};
	expect(nodeOutputText(output)).toBe('search({"q":"x"})');
});

test("dict state, or messages with no AI one: the output pretty-printed", () => {
	expect(nodeOutputText({ draft: "d", score: 3 })).toBe(
		JSON.stringify({ draft: "d", score: 3 }, null, 2),
	);
	const toolOnly = {
		messages: [{ type: "tool", content: "42", tool_call_id: "t1" }],
	};
	expect(nodeOutputText(toolOnly)).toBe(JSON.stringify(toolOnly, null, 2));
	expect(nodeOutputText("plain")).toBe("plain");
});
