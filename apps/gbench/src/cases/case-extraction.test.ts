// Case extraction from one recorded run (node-replay#D4, #D6): top level, subgraph levels down, and the refusals.
import { expect, test } from "bun:test";
import type {
	CallRecord,
	CheckpointStateRecord,
	RunRow,
	TaskIoRecord,
} from "../records";
import { callsOfTask, casesOfRun } from "./case-extraction";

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
		requires: ["configurable.user_id"],
	});
	expect(refused).toEqual([]);
	expect(cases).toEqual([
		{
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
		},
	]);
});

test("the first node's state was written by the graph's entry", () => {
	const { cases } = casesOfRun(flat, {
		node: "gather",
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
		requires: [],
	});
	expect(cases[0]?.parent).toEqual({
		node: "refine",
		values: { topic: "t" },
		asNode: "intake",
	});
});

test("a node two subgraph levels down (a JS server's namespaces): each enclosing graph's state, outermost first", () => {
	const { cases } = casesOfRun(
		{
			run,
			checkpoints: [
				checkpoint("", 1, ["chapter"], { topic: "t" }),
				checkpoint("chapter", 1, ["section"], { topic: "t", outline: "o" }),
				checkpoint("chapter|section", 0, ["write"], { outline: "o" }),
			],
			tasks: [
				task("", "intake", 1, "t-intake"),
				task("", "chapter", 2, "t-chapter"),
				task("chapter", "plan", 1, "t-plan"),
				task("chapter", "section", 2, "t-section"),
				task("chapter|section", "write", 1, "t-write"),
			],
			calls: [modelCall("write", "t-write")],
		},
		{ node: "write", requires: [] },
	);
	expect(cases[0]).toMatchObject({
		namespace: "chapter|section",
		input: { outline: "o" },
		asNode: "__start__",
		calls: 1,
		parent: {
			node: "chapter",
			values: { topic: "t" },
			asNode: "intake",
			inner: {
				node: "section",
				values: { topic: "t", outline: "o" },
				asNode: "plan",
			},
		},
	});
});

test("refused, a line per run and reason with its step calls: a missing requires key, a recording before nested tasks were kept, a fan-out, no state", () => {
	const missing = casesOfRun(
		{ ...flat, run: { ...run, config: {} } },
		{ node: "draft", requires: ["configurable.user_id"] },
	).refused;
	expect(missing).toEqual([
		{
			source: "r4",
			why: "recorded without configurable.user_id, which app needs",
			calls: 1,
		},
	]);
	const deep = casesOfRun(
		{
			run,
			checkpoints: [checkpoint("a:1|b:2", 0, ["inner"], {})],
			tasks: [task("a:1|b:2", "inner", 1, "t1")],
			calls: [],
		},
		{ node: "inner", requires: [] },
	).refused[0]?.why;
	expect(deep).toBe("recorded before nested tasks were kept: record again");
	const fanOut = casesOfRun(
		{
			run,
			checkpoints: [checkpoint("", 1, ["draft", "draft"], {})],
			tasks: [task("", "draft", 2, "a"), task("", "draft", 2, "b")],
			calls: [],
		},
		{ node: "draft", requires: [] },
	).refused;
	expect(fanOut.map(({ why, calls }) => [why, calls])).toEqual([
		["draft ran 2 times in one step (a Send fan-out): not replayed", 2],
	]);
	const noState = casesOfRun(
		{ run, checkpoints: [], tasks: [task("", "draft", 2, "a")], calls: [] },
		{ node: "draft", requires: [] },
	).refused[0]?.why;
	expect(noState).toBe("no recorded state before draft (step 1)");
});

test("a node inside a subgraph sent several times in one step (a Send fan-out) is refused, saying so; sent once, it is a case", () => {
	const sent = (parts: string[]) =>
		casesOfRun(
			{
				run,
				checkpoints: [
					checkpoint(
						"",
						1,
						parts.map(() => "research"),
						{ topic: "t" },
					),
					...parts.map((id) =>
						checkpoint(`research:${id}`, 0, ["think"], { part: id }),
					),
				],
				tasks: [
					task("", "plan", 1, "t-plan"),
					...parts.map((id) => task("", "research", 2, id)),
					...parts.map((id) =>
						task(`research:${id}`, "think", 1, `think-${id}`),
					),
				],
				calls: [],
			},
			{ node: "think", requires: [] },
		);
	expect(sent(["a", "b"]).refused.map(({ why }) => why)).toEqual([
		"it runs inside research, which ran 2 times in one step (a Send fan-out): not replayed",
	]);
	const once = sent(["a"]);
	expect(once.refused).toEqual([]);
	expect(once.cases[0]?.parent).toMatchObject({
		node: "research",
		values: { topic: "t" },
		asNode: "plan",
	});
});

test("a task's calls, priced for its estimate, are its own level's: a call of the same node and step in another subgraph is not (T16)", () => {
	const untagged = (path: string[]) =>
		({
			kind: "model",
			node: "write",
			step: 2,
			path,
			params: {},
		}) as unknown as CallRecord;
	const top = untagged(["write"]);
	const deep = untagged(["chapter", "section", "write"]);
	expect(callsOfTask([top, deep], task("", "write", 2, "t1"))).toEqual([top]);
	expect(
		callsOfTask([top, deep], task("chapter:1|section:2", "write", 2, "t2")),
	).toEqual([deep]);
});

test("an app's run on a thread that goes on: its first step was written by the graph's entry; a value the capture left out is refused", () => {
	const drafts = (msg: string) =>
		casesOfRun(
			{
				run: { ...run, startedBy: "app" },
				checkpoints: [
					{ ...checkpoint("", 7, ["__start__"], {}), source: "input" },
					checkpoint("", 8, ["draft"], { msg }),
				],
				tasks: [task("", "draft", 9, "t-draft")],
				calls: [modelCall("draft", "t-draft")],
			},
			{ node: "draft", requires: [] },
		);
	expect(drafts("hi").cases).toMatchObject([
		{ asNode: "__start__", input: { msg: "hi" }, calls: 1 },
	]);
	const { cases, refused } = drafts("<redacted>");
	expect(cases).toEqual([]);
	expect(refused[0]?.why).toContain("secret-shaped");
});
