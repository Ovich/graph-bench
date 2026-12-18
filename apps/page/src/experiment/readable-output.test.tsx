import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReadableOutput } from "./readable-output";
import { GraderChip } from "./verdict-parts";

test("a messages state reads as a transcript: roles, text, tool calls as chips, never the stored JSON", () => {
	const html = renderToStaticMarkup(
		<ReadableOutput
			output={{
				messages: [
					{ type: "human", content: "count the words please" },
					{
						content: [
							{ type: "text", text: "Counting." },
							{ type: "tool_use", name: "word_count", input: { text: "abc" } },
						],
						additional_kwargs: { role: "assistant", id: "msg_1" },
						response_metadata: { usage: { input_tokens: 3 } },
					},
					{
						type: "tool",
						name: "word_count",
						tool_call_id: "t1",
						content: "3",
					},
				],
				turns: 2,
			}}
		/>,
	);
	expect(html).toContain('data-testid="transcript"');
	expect(html).toContain("count the words please");
	expect(html).toContain("Counting.");
	expect(html).toContain("word_count(");
	expect(html).toContain("role-tool");
	expect(html).not.toContain("additional_kwargs");
	expect(html).not.toContain("response_metadata");
	expect(html).toContain(">turns<");
	expect(html).toContain('data-testid="raw-output-toggle"');
});

test("a LangChain serialized message ({lc, id, kwargs}) reads by its class's role", () => {
	const html = renderToStaticMarkup(
		<ReadableOutput
			output={[
				{
					lc: 1,
					type: "constructor",
					id: ["langchain_core", "messages", "AIMessage"],
					kwargs: { content: "hello there" },
				},
			]}
		/>,
	);
	expect(html).toContain("role-assistant");
	expect(html).toContain("hello there");
});

test("a grader chip is one letter, its full name in the tooltip", () => {
	const html = renderToStaticMarkup(<GraderChip grader="pairwise" />);
	expect(html).toContain(">P<");
	expect(html).toContain('title="LLM · pairwise"');
});

test("a pairwise reason in A/B terms reads in the versions' names for its order", () => {
	const { reasonInNames } = require("./pair-view");
	expect(
		reasonInNames("A calls the tool; B ignores it", "a", "original", "v2"),
	).toBe("original calls the tool; v2 ignores it");
	expect(reasonInNames("reply A ignores; B calls", "b", "original", "v2")).toBe(
		"v2 ignores; original calls",
	);
});

test("a side's calls fold to their path and totals, never a class name", () => {
	const { CallRows } = require("./pair-view");
	const call = (node: string, label?: string) => ({
		node,
		...(label ? { label } : {}),
		model: "claude-haiku-5-5",
		effort: "low",
		cost: 0.001,
		cache: { read: 10, write: 0 },
	});
	const html = renderToStaticMarkup(
		<CallRows
			calls={[
				call("rewrite", "CachedChatAnthropic"),
				call("rewrite", "CachedChatAnthropic"),
				call("rewrite_again", "offer.settle"),
			]}
			cost={0.003}
			ms={1200}
		/>,
	);
	expect(html).toContain("rewrite ×2 → rewrite_again");
	expect(html).toContain("haiku-5-5");
	expect(html).toContain("offer.settle");
	expect(html).not.toContain("CachedChatAnthropic");
	expect(html).toMatch(/<details[^>]*data-component="CallList"/);
});
