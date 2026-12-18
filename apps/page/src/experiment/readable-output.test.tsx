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
	expect(html).toContain(">word_count<");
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

test("a pairwise reason in A/B terms reads in the versions' names for its order", () => {
	const { reasonInNames } = require("./pair-view");
	expect(
		reasonInNames("A calls the tool; B ignores it", "a", "original", "v2"),
	).toBe("original calls the tool; v2 ignores it");
	expect(reasonInNames("reply A ignores; B calls", "b", "original", "v2")).toBe(
		"v2 ignores; original calls",
	);
});

test("layout A: judges on top in version names, agree reads stable, a split reads unstable; Prompt changes; ids in the foot", () => {
	const { PairView } = require("./pair-view");
	const side = (version: string) => ({
		id: `exp:1/c1/${version}/1`,
		case: "c1",
		version,
		commit: "a41c9e2",
		nodes: [{ node: "write", output: "x" }],
		calls: [],
		cost: 0,
		ms: 0,
	});
	const pick = (reading: string, value: number, shownFirst: "a" | "b") => ({
		reading,
		grader: "pairwise",
		side: "pair",
		value,
		shownFirst,
		why: "A keeps it; B drops it",
	});
	const html = renderToStaticMarkup(
		<PairView
			pair={{
				id: "p1",
				case: "c1",
				sources: {},
				a: side("original"),
				b: side("v4"),
				judgements: [
					pick("kept", 1, "a"),
					pick("kept", 1, "b"),
					pick("tone", 1, "a"),
					pick("tone", 0, "b"),
				],
			}}
			a="original"
			b="v4"
			node="write"
		/>,
	);
	expect(html).toContain("both orders agree");
	expect(html).toContain(">stable<");
	expect(html).toContain("split · original / v4");
	expect(html).toContain(">unstable<");
	expect(html).toContain("original keeps it; v4 drops it");
	expect(html).toContain("2 orders");
	expect(html).toContain("judged on write");
	expect(html).toContain("exp:1/c1/original/1 · exp:1/c1/v4/1");
});
