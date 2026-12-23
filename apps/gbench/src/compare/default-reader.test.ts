// The default reader (node-replay#D18): a node's output holding messages reads as its last AI message's text, JS and
// Python serializations alike; a dict state's output as pretty JSON; several nodes each under `### <node>`.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RubricCriterion, StoreLine } from "@graph-bench/contracts";
import { selfCommand } from "../lib/self-command";
import type { SampleRecord } from "../records";
import { drawComparison } from "./comparison-draw";
import { readSizeText } from "./question-tries";
import {
	changedStateText,
	nodeOutputText,
	samplesRead,
} from "./sample-reading";
import { caseStoreView, storeViewOf } from "./store-view";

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
			'add ["facts"] "k1": {"fact":"likes tea"}',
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
		'"reusable facts": each output is ~1 kB as recorded, small enough for a judge to read a pair whole',
	);
	expect(readSizeText(question, [wholeGraphSample(large, {})], SCRIPTS)).toBe(
		'"reusable facts": each output is ~70 kB as recorded, too large for a judge to read a pair whole: name a read: for this question',
	);
});

/** A whole graph's sample that read its CV from the store (a get) and wrote one fact; `said` is its final state. */
const cvSample = (version: string, said: string): SampleRecord => ({
	...wholeGraphSample({ summary: said }, {}),
	id: `exp:1/c1/${version}/1`,
	version,
	store: storeViewOf(
		{
			namespaces: [["cv"], ["notes"]],
			items: [
				{ namespace: ["cv"], key: "u1", value: { text: "Rust, 5 years" } },
				{ namespace: ["notes"], key: "n1", value: "never read" },
			],
		},
		[
			{
				type: "store",
				entry: "e1",
				node: "read",
				step: 1,
				seq: 1,
				op: "get",
				namespace: ["cv"],
				key: "u1",
				result: {
					namespace: ["cv"],
					key: "u1",
					value: { text: "Rust, 5 years" },
				},
			} as StoreLine,
			{
				type: "store",
				entry: "e1",
				node: "write",
				step: 2,
				seq: 2,
				op: "put",
				namespace: ["notes"],
				key: "n2",
				value: said,
			} as StoreLine,
		],
	),
});

const drawnOn = (criteria: RubricCriterion[], recordsFolder = "none") =>
	drawComparison({
		experiment: 1,
		set: "tuning",
		a: "original",
		b: "v2",
		barOf: () => ({ confidence: 0.95, least: 6, tried: 1, rubric: 1 }),
		threads: { c1: "t1" },
		folder: "judge",
		scripts: { recordsFolder, self: selfCommand() },
		criteria,
		samples: {
			a: [cvSample("original", "knows Rust")],
			b: [cvSample("v2", "knows Go")],
		},
	});

test("T55: the default reading shows the store items the runs read, once a pair, before each output and its changes", () => {
	const drawn = drawnOn([
		{ name: "tone", asks: "Which?", grader: "pairwise", nodes: ["intake"] },
		{
			name: "nothing invented",
			asks: "Only what the CV says?",
			grader: "yes or no",
			nodes: ["intake"],
		},
	]);
	const pairwise =
		[...drawn.texts].find(([path]) => path.includes("pairwise"))?.[1] ?? "";
	expect(pairwise.match(/### store read/g)).toHaveLength(1);
	expect(pairwise).toContain('["cv"] "u1": {"text":"Rust, 5 years"}');
	expect(pairwise).not.toContain("never read");
	expect(pairwise.indexOf("store read")).toBeLessThan(
		pairwise.indexOf("  output A:"),
	);
	const single =
		[...drawn.texts].find(([path]) => path.includes("single"))?.[1] ?? "";
	expect(single.indexOf("### store read")).toBeLessThan(
		single.indexOf("### store changes"),
	);
});

test("T55: a reader receives the run's store, seed, changes and misses; its reading shows no store of the bench's", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-store-reader-"));
	mkdirSync(join(home, "readers"));
	writeFileSync(
		join(home, "readers", "cv.mjs"),
		"export default ({ store }) => ['cv ' + store.seed.find((each) => each.key === 'u1').value.text, store.changes.length + ' change', store.misses.length + ' misses'].join('; ');",
	);
	const drawn = drawnOn(
		[
			{
				name: "nothing invented",
				asks: "Only what the CV says?",
				grader: "yes or no",
				nodes: ["intake"],
				reader: "cv",
			},
		],
		home,
	);
	const [single = ""] = drawn.texts.values();
	expect(single).toContain("cv Rust, 5 years; 1 change; 0 misses");
	expect(single).not.toContain("store read");
});

test("T57: a store-reading reader's size in the dry run grows with the seed, and the draw hands out the same text", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-store-size-"));
	mkdirSync(join(home, "readers"));
	writeFileSync(
		join(home, "readers", "cv.mjs"),
		"export default ({ store, nodes }) => store.seed[0].value + '\\n' + nodes.at(-1).output.summary;",
	);
	const question: RubricCriterion = {
		name: "nothing invented",
		asks: "Only what the CV says?",
		grader: "yes or no",
		nodes: ["intake"],
		reader: "cv",
	};
	const seeded = (cv: string, version = "v2"): SampleRecord => {
		const { store: _, ...sample } = wholeGraphSample({ summary: "s" }, {});
		const seed = {
			namespaces: [["cv"]],
			items: [{ namespace: ["cv"], key: "u1", value: cv }],
		};
		const store = caseStoreView({ name: "c1", seed });
		return {
			...sample,
			id: `exp:1/c1/${version}/1`,
			version,
			...(store ? { store } : {}),
		};
	};
	const scripts = { recordsFolder: home, self: selfCommand() };
	expect(readSizeText(question, [seeded("c".repeat(1_000))], scripts)).toBe(
		'"nothing invented": each output is ~1 kB as recorded, small enough for a judge to read a pair whole',
	);
	expect(readSizeText(question, [seeded("c".repeat(9_000))], scripts)).toBe(
		'"nothing invented": each output is ~9 kB as recorded, small enough for a judge to read a pair whole',
	);
	const cv = Array.from({ length: 900 }, (_, at) => `skill ${at}`).join("\n");
	const drawn = drawComparison({
		experiment: 1,
		set: "tuning",
		a: "original",
		b: "v2",
		barOf: () => ({ confidence: 0.95, least: 6, tried: 1, rubric: 1 }),
		threads: { c1: "t1" },
		folder: "judge",
		scripts,
		criteria: [question],
		samples: { a: [seeded(cv, "original")], b: [seeded(cv)] },
	});
	const [single = ""] = drawn.texts.values();
	// as handed out: each line of the output indented under its case
	expect(single.replaceAll("\n    ", "\n")).toContain(`${cv}\ns`);
});
