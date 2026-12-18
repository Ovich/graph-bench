// Case extraction from one recorded run (node-replay#D4, #D6): top level, one subgraph level down, and the refusals.
import { expect, test } from "bun:test";
import type {
	CallRecord,
	CheckpointStateRecord,
	RunRow,
	TaskIoRecord,
} from "../records";
import { casesOfRun } from "./case-extraction";

const run = {
	graphId: "app",
	name: "r4",
	startedAt: "2026-12-18T10:00:00.000Z",
	config: { user_id: "u1" },
} as unknown as RunRow;

const checkpoint = (
	namespace: string,
	step: number,
	next: string[],
	values: unknown,
): CheckpointStateRecord => ({
	namespace,
	checkpointId: `${namespace}-${step}`,
	step,
	next,
	values,
	createdAt: "",
});

const task = (
	namespace: string,
	node: string,
	step: number,
	taskId: string,
): TaskIoRecord => ({ namespace, node, step, taskId, input: {} });

const modelCall = (node: string, taskId: string, labels: string[] = []) =>
	({
		kind: "model",
		node,
		step: 0,
		params: { taskId, labels },
	}) as unknown as CallRecord;

// gather → draft (2 calls) → rewrite; draft's input is the checkpoint gather wrote at step 1
const flat = {
	run,
	checkpoints: [
		checkpoint("", 0, ["gather"], { msg: "" }),
		checkpoint("", 1, ["draft"], { msg: "hi" }),
		checkpoint("", 2, ["rewrite"], { msg: "hi", offer: "x" }),
	],
	tasks: [
		task("", "gather", 1, "t-gather"),
		task("", "draft", 2, "t-draft"),
		task("", "rewrite", 3, "t-rewrite"),
	],
	calls: [
		modelCall("draft", "t-draft", ["offer.draft"]),
		modelCall("draft", "t-draft", ["brief.draft"]),
		modelCall("rewrite", "t-rewrite"),
	],
};

test("a top-level node's case: the state before it, written as the node that wrote it", () => {
	const { cases, refused } = casesOfRun(flat, {
		node: "draft",
		tag: "review",
		requires: ["configurable.user_id"],
	});
	expect(refused).toEqual([]);
	expect(cases).toEqual([
		{
			tag: "review",
			graph: "app",
			node: "draft",
			namespace: "",
			sourceRun: "r4",
			taskId: "t-draft",
			step: 2,
			input: { msg: "hi" },
			asNode: "gather",
			configurable: { user_id: "u1" },
			startedAt: "2026-12-18T10:00:00.000Z",
			calls: 2,
			set: "tuning",
		},
	]);
});

test("--call keeps only the inputs whose node made a call of that label, a pattern too", () => {
	const asked = { node: "draft", tag: "review", requires: [] };
	expect(casesOfRun(flat, { ...asked, call: "*.draft" }).cases).toHaveLength(1);
	expect(casesOfRun(flat, { ...asked, call: "offer" }).cases).toHaveLength(1);
	expect(casesOfRun(flat, { ...asked, call: "other" }).cases).toHaveLength(0);
	// node-replay#D19: rewrite's call carries no label: counted, so the answer can say how to get labels
	const rewrite = casesOfRun(flat, { ...asked, node: "rewrite", call: "x.y" });
	expect(rewrite.cases).toHaveLength(0);
	expect(rewrite.unlabelled).toBe(1);
	expect(casesOfRun(flat, { ...asked, call: "other" }).unlabelled).toBe(0);
});

test("the first node's state was written by the graph's entry", () => {
	const { cases } = casesOfRun(flat, {
		node: "gather",
		tag: "g",
		requires: [],
	});
	expect(cases[0]?.asNode).toBe("__start__");
});

test("a node one subgraph level down: its subgraph's state, and the parent's before the subgraph", () => {
	const nested = {
		run,
		checkpoints: [
			checkpoint("", 1, ["refine"], { topic: "t", stage: "refining" }),
			checkpoint("refine:t-refine", 0, ["outline"], { topic: "t" }),
			checkpoint("refine:t-refine", 1, ["polish"], { topic: "t", doc: 1 }),
		],
		tasks: [
			task("", "intake", 1, "t-intake"),
			task("", "refine", 2, "t-refine"),
			task("refine:t-refine", "outline", 1, "t-outline"),
			task("refine:t-refine", "polish", 2, "t-polish"),
		],
		calls: [],
	};
	const { cases, refused } = casesOfRun(nested, {
		node: "polish",
		tag: "n",
		requires: [],
	});
	expect(refused).toEqual([]);
	expect(cases[0]).toMatchObject({
		namespace: "refine:t-refine",
		input: { topic: "t", doc: 1 },
		asNode: "outline",
		parent: {
			node: "refine",
			values: { topic: "t", stage: "refining" },
			asNode: "intake",
		},
	});
});

test("a JS server's subgraph namespace names no task id: the parent's one task of that node", () => {
	const nested = {
		run,
		checkpoints: [
			checkpoint("", 1, ["refine"], { topic: "t" }),
			checkpoint("refine", 1, ["polish"], { topic: "t", doc: 1 }),
		],
		tasks: [
			task("", "intake", 1, "t-intake"),
			task("", "refine", 2, "t-refine"),
			task("refine", "outline", 1, "t-outline"),
			task("refine", "polish", 2, "t-polish"),
		],
		calls: [],
	};
	const { cases } = casesOfRun(nested, {
		node: "polish",
		tag: "n",
		requires: [],
	});
	expect(cases[0]?.parent).toEqual({
		node: "refine",
		values: { topic: "t" },
		asNode: "intake",
	});
});

test("refused, one line each: a missing requires key, two levels down, a fan-out, no state", () => {
	const missing = casesOfRun(
		{ ...flat, run: { ...run, config: {} } },
		{ node: "draft", tag: "review", requires: ["configurable.user_id"] },
	).refused;
	expect(missing).toEqual([
		{
			source: "review-r4-s2",
			why: "recorded run lacks configurable.user_id (replay.app.requires)",
			next: "record the run again with configurable.user_id in its config: gbench run app --config-file <file>",
		},
	]);
	const deep = casesOfRun(
		{
			run,
			checkpoints: [],
			tasks: [task("a:1|b:2", "inner", 1, "t1")],
			calls: [],
		},
		{ node: "inner", tag: "d", requires: [] },
	).refused[0]?.why;
	expect(deep).toContain("2 subgraph levels down");
	const fanOut = casesOfRun(
		{
			run,
			checkpoints: [checkpoint("", 1, ["draft", "draft"], {})],
			tasks: [task("", "draft", 2, "a"), task("", "draft", 2, "b")],
			calls: [],
		},
		{ node: "draft", tag: "f", requires: [] },
	).refused;
	expect(fanOut[0]?.why).toContain("Send fan-out");
	const noState = casesOfRun(
		{ run, checkpoints: [], tasks: [task("", "draft", 2, "a")], calls: [] },
		{ node: "draft", tag: "s", requires: [] },
	).refused[0]?.why;
	expect(noState).toBe(
		"not replayable: no recorded state before draft (step 1)",
	);
});
