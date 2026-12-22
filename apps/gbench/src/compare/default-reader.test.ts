// The default reader (node-replay#D18): a node's output holding messages reads as its last AI message's text, JS and
// Python serializations alike; a dict state's output as pretty JSON; several nodes each under `### <node>`.
import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import type { RubricCriterion, StoreLine } from "@graph-bench/contracts";
import type { SampleRecord } from "../records";
import { readSizeText } from "./question-tries";
import {
	changedStateText,
	nodeOutputText,
	samplesRead,
} from "./sample-reading";
import { storeViewOf } from "./store-view";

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

const wholeGraphSample = (values: unknown, input: unknown): SampleRecord => ({
	id: "exp:1/c1/v2/1",
	caseName: "c1",
	version: "v2",
	commit: "abc1234",
	nodes: [
		{ node: "read", output: { notes: "n" } },
		{ node: "intake", output: values, isFinalState: true },
	],
	sources: input,
	calls: [],
	cost: 0,
	cache: { read: 0, write: 0 },
	ms: 1,
	store: storeViewOf({ namespaces: [["facts"]], items: [] }, [
		{
			type: "store",
			entry: "e1",
			node: "write",
			step: 2,
			seq: 1,
			op: "put",
			namespace: ["facts"],
			key: "k1",
			value: { fact: "likes tea" },
		} as StoreLine,
	]),
	at: "2026-12-22T00:00:00Z",
});

const SCRIPTS = { recordsFolder: tmpdir(), self: [] };

test("T49: a whole graph's final state reads as what its run changed against the input, its store writes after, never the whole state", () => {
	const big = "x".repeat(50_000);
	const input = { messages: [{ type: "human", content: "hi" }], document: big };
	const values = {
		...input,
		messages: [...input.messages, { type: "ai", content: "noted" }],
		summary: "likes tea",
	};
	const read = samplesRead(
		[wholeGraphSample(values, input)],
		["intake"],
		SCRIPTS,
	);
	const text = read.get("exp:1/c1/v2/1");
	expect(text).toBe(
		[
			"### state changed",
			'messages (+1): [{"type":"ai","content":"noted"}]',
			'summary: "likes tea"',
			"",
			"### store changes",
			'add ["facts"] k1: {"fact":"likes tea"}',
		].join("\n"),
	);
	expect(changedStateText(input, input)).toBe("");
});

test("T49: the dry run's size of an output as read, warned over what a judge reads whole a pair", () => {
	const question: RubricCriterion = {
		name: "reusable facts",
		asks: "Are the facts reusable?",
		grader: "pairwise",
		nodes: ["intake"],
	};
	const small = { summary: "s" };
	const large = { summary: "y".repeat(70_000) };
	expect(readSizeText(question, [wholeGraphSample(small, {})], SCRIPTS)).toBe(
		'"reusable facts": each output is ~1 kB as recorded',
	);
	expect(readSizeText(question, [wholeGraphSample(large, {})], SCRIPTS)).toBe(
		'"reusable facts": each output is ~70 kB as recorded: name a read: for this question',
	);
});
