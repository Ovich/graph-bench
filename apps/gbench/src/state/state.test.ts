import { describe, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import agentTurn1 from "./fixtures/agent_py.turn1.json";
import agentTurn2 from "./fixtures/agent_py.turn2.json";
import nestedJs from "./fixtures/nested_js.run.json";
import nestedPy from "./fixtures/nested_py.run.json";
import { StateAnswers } from "./state-answers";
import { diffShapeOf } from "./state-diff";
import {
	type CapturedRun,
	capturedSource,
} from "./state-fixtures.test-support";
import { StateReading } from "./state-reading";
import type { CheckpointState, RunOnThread, StateSource } from "./state-source";

const context = { records: { project: { name: "demo" } } };
const nested = capturedSource([nestedPy as unknown as CapturedRun]);
const r1 = { graphId: "nested_py", name: "r1" };
const agent = capturedSource([
	agentTurn1,
	agentTurn2,
] as unknown as CapturedRun[]);

describe("state of nested_py", () => {
	test("--state: one line per step, each its address, writers from task results, the subgraph's steps addressed", () => {
		const shown = StateAnswers.steps(context, nested, r1, { steps: true });
		expect(shown.exit).toBe(EXIT.done);
		const lines = shown.text
			.split("\n")
			.filter((line) => !line.startsWith(" "));
		expect(
			lines
				// past the summary and its channel lines (graph-bench-field-fixes#D2)
				.slice(
					1 + ((shown.data as { changed?: unknown[] }).changed ?? []).length,
					-1,
				)
				.every((line) => line.startsWith("nested_py/r1/state@")),
		).toBe(true);
		expect(shown.text).toContain("by intake");
		expect(shown.text).toMatch(/state@\d+\/ns:refine@\d+/);
		expect(shown.text).toMatch(/requirements {2}appended \d+/);
	});

	test("--changed: every step that touched the list, keyed by id", () => {
		const history = StateReading.changed(nested, r1, "requirements");
		expect(history.changes.length).toBeGreaterThan(0);
		expect(history.changes.every((change) => change.writer)).toBe(true);
	});

	test("--find: the first step and path", () => {
		const found = StateReading.find(nested, r1, "graph-bench");
		expect(found?.path).toBe("topic");
	});

	test("--check exits 0 on a state that matches its schema, 1 on one that does not", () => {
		expect(
			StateAnswers.check(context, nested, r1, { allSteps: true }).exit,
		).toBe(EXIT.done);
		const broken = {
			...nested,
			checkpoints: () =>
				nested.checkpoints(r1).map((checkpoint) => ({
					...checkpoint,
					values: { ...checkpoint.values, stage: "lost" },
				})),
		};
		const shown = StateAnswers.check(context, broken, r1, {});
		expect(shown.exit).toBe(EXIT.failed);
		expect(shown.text).toContain("nested_py/r1/state@");
		expect(shown.text).toContain(":stage  enum");
	});

	test("--check with no state schema known exits 2 with the reason, next: gbench doctor (field-fixes#D5, #D10)", () => {
		const schemaless = { ...nested, schemas: () => undefined };
		const shown = StateAnswers.check(context, schemaless, r1, {});
		expect(shown.exit).toBe(EXIT.refused);
		expect(shown.text).toContain(
			"no state schema: the server's schema extraction returned none for nested_py",
		);
		expect(shown.next).toEqual(["gbench doctor"]);
		const thread = StateAnswers.threadCheck(
			context,
			{ ...agent, schemas: () => undefined },
			{ graphId: "agent_py", threadId: agentTurn1.threadId },
			{},
		);
		expect(thread.exit).toBe(EXIT.refused);
	});

	test("--state-schema: declared types and roles", () => {
		const channels = StateReading.schema(nested, "nested_py") ?? [];
		expect(channels.find((channel) => channel.channel === "stage")?.type).toBe(
			'"new" | "refining" | "done"',
		);
		expect(
			channels.find((channel) => channel.channel === "requirements")?.type,
		).toBe("array<Requirement>");
		expect(channels.find((channel) => channel.channel === "topic")?.role).toBe(
			"input/output",
		);
	});

	test("a value by its address", () => {
		const shown = StateAnswers.value(
			context,
			nested,
			r1,
			"state@1",
			"topic",
			{},
		);
		expect(shown.exit).toBe(EXIT.done);
		expect(shown.text).toContain('"graph-bench"');
	});

	test("bounded: a cut answer says what was left and names a narrower command", () => {
		const shown = StateAnswers.steps(context, nested, r1, { maxTokens: 20 });
		expect(shown.truncated).toBe(true);
		expect(
			(shown.data as { truncated: { shown: number } }).truncated.shown,
		).toBe(1);
		expect(shown.next[0]).toContain("--node");
	});
});

test("nested_js reads the same way", () => {
	const source = capturedSource([nestedJs as unknown as CapturedRun]);
	const run = { graphId: "nested_js", name: "r1" };
	expect(StateReading.steps(source, run).length).toBeGreaterThan(3);
	expect(StateAnswers.check(context, source, run, {}).exit).toBe(EXIT.done);
});

describe("a thread of agent_py", () => {
	const thread = { graphId: "agent_py", threadId: agentTurn1.threadId };

	test("the thread: one block per run, its turn", () => {
		const shown = StateAnswers.thread(context, agent, thread, {});
		expect(shown.text).toContain("2 runs");
		expect(shown.text).toContain("agent_py/r2  turn 2");
	});

	test("--changed across turns, --since names the last writer", () => {
		const history = StateReading.changed(agent, thread, "messages");
		expect(new Set(history.changes.map((change) => change.turn))).toEqual(
			new Set([1, 2]),
		);
		const since = StateAnswers.changed(context, agent, thread, "messages", {
			sinceTurn: 3,
		});
		// V1-8: a turn the thread does not have is refused
		expect(since.exit).toBe(EXIT.refused);
		expect(since.text).toContain("no turn 3; it has 2 turns");
	});
});

describe("fixes of verify 1", () => {
	test("V1-1: --changed covers the subgraph's steps and their writers", () => {
		const writers = StateReading.changed(nested, r1, "document").changes.map(
			(change) => `${change.stepRef} ${change.writer}`,
		);
		expect(writers).toContain("state@1/ns:refine@1 outline");
		expect(writers).toContain("state@1/ns:refine@2 polish");
	});

	test("V1-6: a channel's description from its $defs", () => {
		const document = StateReading.schema(nested, "nested_py", "document")?.[0];
		expect(document?.description).toBe(
			"The document, rewritten whole by each writer.",
		);
	});

	test("V1-2: a subgraph value address is read back", () => {
		const shown = StateAnswers.value(
			context,
			nested,
			r1,
			"state@1/ns:refine@2",
			"document.version",
			{},
		);
		expect(shown.exit).toBe(EXIT.done);
		expect(shown.text).toContain("2");
	});

	test("V1-7: an unknown node is refused with the nodes that ran", () => {
		const shown = StateAnswers.steps(context, nested, r1, { node: "nosuch" });
		expect(shown.exit).toBe(EXIT.refused);
		expect(shown.text).toContain("intake");
	});
});

describe("field fixes", () => {
	test("F2/D2: --state opens on the run's changes counted, routers folded, --steps unfolds", () => {
		const shown = StateAnswers.steps(context, nested, r1, {});
		const lines = shown.text.split("\n");
		expect(lines[1]).toMatch(/^\w+: (\d+ (items?|keys?) |value replaced)/);
		expect(shown.text).toMatch(/requirements: \d+ items? added/);
		const data = shown.data as { changed: { channel: string }[] };
		expect(data.changed.length).toBeGreaterThan(0);
		const all = StateAnswers.steps(context, nested, r1, { steps: true });
		expect(
			(all.data as { items: unknown[] }).items.length,
		).toBeGreaterThanOrEqual((shown.data as { items: unknown[] }).items.length);
	});

	test("F2/D3: next names the node that changed most, never one that wrote nothing", () => {
		const shown = StateAnswers.steps(context, nested, r1, {});
		expect(shown.next[0]).toMatch(
			/--state --node (outline|polish|refine|intake)/,
		);
	});

	test("F2/D12: a list counted by key", async () => {
		const { countedChange } = await import("./state-diff");
		expect(countedChange([{ id: 1 }], [{ id: 1, x: 1 }, { id: 2 }])).toBe(
			"1 item added, 1 changed",
		);
		expect(countedChange({ a: 1 }, { a: 2, b: 1 })).toBe("2 keys changed");
		expect(countedChange("a", "b")).toBe("value replaced");
		expect(countedChange("a", undefined)).toBe("removed");
	});

	test("F3/D11: a subgraph's first write in turn 2 diffs against turn 1's end", () => {
		const twice = capturedSource([
			nestedPy,
			nestedPy,
		] as unknown as CapturedRun[]);
		const r2 = { graphId: "nested_py", name: "r2" };
		const first = StateReading.steps(twice, r2).find((step) =>
			step.stepRef.includes("/ns:refine@input"),
		);
		expect(first?.changes.every((change) => change.baseline?.turn === 1)).toBe(
			true,
		);
		const once = StateReading.steps(nested, r1).find((step) =>
			step.stepRef.includes("/ns:refine@input"),
		);
		expect(once?.changes.every((change) => change.baseline === null)).toBe(
			true,
		);
	});

	test("D2: the thread view heads each run with its changes counted", () => {
		const thread = { graphId: "agent_py", threadId: agentTurn1.threadId };
		const shown = StateAnswers.thread(context, agent, thread, {});
		expect(shown.text).toMatch(/messages: \d+ items? added/);
	});
});

/** The nested capture reshaped by hand: `reshape` gets each stream part's event and data, a copy. */
function reshapedNested(
	reshape: (event: string, data: Record<string, unknown>) => void,
): CapturedRun {
	const copy = structuredClone(nestedPy) as unknown as CapturedRun;
	for (const part of copy.stream) reshape(part.event, part.data);
	return copy;
}

describe("field fixes 2: subgraph state (graph-bench-field-fixes-2)", () => {
	test("D4/D9: the summary lists each channel a subgraph changed, its writers and the parent's take-up", () => {
		const shown = StateAnswers.steps(context, nested, r1, {});
		expect(shown.text).toContain(
			"  refine › requirements: 3 items added by outline, polish → parent: 3 items added by refine",
		);
		const data = shown.data as { subgraphChanged?: { channel: string }[] };
		expect(data.subgraphChanged?.map((each) => each.channel)).toContain(
			"requirements",
		);
	});

	test("D8: a subgraph's channel the parent does not take up reads → parent: unchanged", () => {
		const held = reshapedNested((event, data) => {
			const step = (data.metadata as { step?: number } | undefined)?.step;
			const values = data.values as Record<string, unknown> | undefined;
			if (event === "checkpoints" && values && (step ?? 0) >= 2)
				values.requirements = [];
			if (event === "tasks" && Array.isArray(data.result))
				data.result = (data.result as [string, unknown][]).filter(
					([channel]) => channel !== "requirements",
				);
		});
		const shown = StateAnswers.steps(context, capturedSource([held]), r1, {});
		expect(shown.text).toContain(
			"  refine › requirements: 3 items added by outline, polish → parent: unchanged",
		);
	});

	test("D5: a subgraph's channels past 20 are counted, next its node", () => {
		const crowded = reshapedNested((event, data) => {
			const values = data.values as Record<string, unknown> | undefined;
			if (event === "checkpoints|refine" && values)
				for (let index = 0; index < 25; index++)
					values[`extra${index}`] =
						(data.metadata as { step: number }).step >= 2 ? index : null;
		});
		const shown = StateAnswers.steps(
			context,
			capturedSource([crowded]),
			r1,
			{},
		);
		expect(shown.text).toMatch(/ {2}… \d+ more in refine/);
		expect(shown.next.some((line) => line.endsWith("--node refine"))).toBe(
			true,
		);
	});

	test("D3/D10: a subgraph's input step reads @input; @-1 is still read back", () => {
		const steps = StateReading.steps(nested, r1).map((step) => step.stepRef);
		expect(steps).toContain("state@1/ns:refine@input");
		expect(
			steps.some((step) => step.includes("@-1/") || /ns:[^@]+@-1/.test(step)),
		).toBe(false);
		const value = StateAnswers.value(
			context,
			nested,
			r1,
			"state@1/ns:refine@-1",
			"",
			{},
		);
		expect(value.exit).toBe(EXIT.done);
	});

	test("D2/D7: --changed lists the items changed keyed by id plus occurrence, never the whole value", async () => {
		const { itemChanges } = await import("./state-diff");
		const { valueAt } = await import("./state-paths");
		const before = [{ id: "r1", text: "a" }];
		const after = [...before, { id: "r1", text: "b" }, { id: "r2", text: "c" }];
		expect(
			itemChanges(before, after)?.map((each) => `${each.how}${each.step}`),
		).toEqual(["added[id=r1#2]", "added[id=r2]"]);
		expect(valueAt({ list: after }, "list[id=r1#2].text")).toBe("b");
		const twice = capturedSource([
			nestedPy,
			nestedPy,
		] as unknown as CapturedRun[]);
		const shown = StateAnswers.changed(
			context,
			twice,
			{ graphId: "nested_py", name: "r2" },
			"requirements",
			{},
		);
		const seeded = shown.text
			.split("\n")
			.find((line) => line.includes("ns:refine@input:requirements"));
		expect(seeded).toContain("vs turn 1");
		expect(seeded).toContain("3 items removed: -[id=r1] | -[id=r2] | -[id=r3]");
		expect(seeded).not.toContain("Explain graph-bench");
	});
});

const hex32 = (n: number) => n.toString(16).padStart(32, "0");

/** A JOBAPP-shaped thread: a parent's list of `{id: <32 hex>, text, verdict}`, a subgraph entered on turn 2. */
function jobappThread(gathererValues: Record<string, unknown>): StateSource {
	const requirements = [1, 2, 3].map((n) => ({
		id: hex32(n),
		text: `requirement ${n}`,
		verdict: "open",
	}));
	const root = (run: string, step: number): CheckpointState => ({
		checkpointId: `${run}-${step}`,
		parentId: null,
		namespace: "",
		step,
		source: "loop",
		next: [],
		values: { requirements, written: step },
	});
	const checkpoints: Record<string, CheckpointState[]> = {
		r1: [root("r1", 18)],
		r2: [
			root("r2", 19),
			{
				checkpointId: "g-input",
				parentId: "g-turn1-end",
				namespace: "gatherer:task-1",
				step: 5,
				source: "input",
				next: [],
				values: gathererValues,
			},
		],
	};
	const run = (name: string, index: number): RunOnThread => ({
		graphId: "application",
		name,
		threadId: "t",
		status: "success",
		startedAt: `2026-12-06T12:00:0${index}Z`,
		calls: 0,
		tokens: null,
		costUsd: null,
	});
	return {
		checkpoints: (ref) => checkpoints[ref.name] ?? [],
		tasks: () => [],
		schemas: () => undefined,
		runsOfThread: () => [run("r1", 0), run("r2", 1)],
		threadOf: () => ({ graphId: "application", threadId: "t" }),
		modelCallSteps: () => [],
	};
}

describe("a subgraph's input step on a thread's later turn (JOBAPP application/v2)", () => {
	const v2 = { graphId: "application", name: "r2" };
	const inputLine = (source: StateSource) =>
		StateAnswers.changed(context, source, v2, "requirements", {})
			.text.split("\n")
			.find((line) => line.includes("ns:gatherer@input:requirements"));

	test("a parent channel the subgraph does not hold is none of its changes, never value replaced", () => {
		const source = jobappThread({ written: 1 });
		expect(inputLine(source)).toBeUndefined();
		const step = StateReading.steps(source, v2).find((each) =>
			each.stepRef.includes("ns:gatherer@input"),
		);
		expect(step?.changes.map((change) => change.channel)).toEqual(["written"]);
	});

	test("a seeded list lists only its changed items, keyed by id, vs turn 1", () => {
		const seeded = [1, 2, 3].map((n) => ({
			id: hex32(n),
			text: `requirement ${n}`,
			verdict: n === 2 ? "met" : "open",
		}));
		const line = inputLine(jobappThread({ requirements: seeded }));
		expect(line).toContain("vs turn 1");
		expect(line).toContain(`[id=${hex32(2)}]`);
		expect(line).not.toContain("value replaced");
		expect(line).not.toContain("requirement 1");
	});
});

describe("ranked readings (graph-bench-large-state#D1–#D3)", () => {
	const checkpoint = (
		namespace: string,
		step: number,
		values: Record<string, unknown>,
		source = "loop",
	): CheckpointState => ({
		checkpointId: `${namespace}#${step}`,
		parentId: null,
		namespace,
		step,
		source,
		next: [],
		values,
	});
	const ranking: StateSource = {
		checkpoints: () => [
			checkpoint("", -1, { question: "q" }, "input"),
			checkpoint("sub:abcdef12", 0, { notes: ["a"], scratch: 1 }),
			checkpoint("sub:abcdef12", 1, { notes: ["a", "b"], scratch: 2 }),
			checkpoint("", 1, {
				question: "q?",
				answer: "yes",
				draft: "a long draft text",
				scratch: 99,
				big: "x".repeat(50),
			}),
		],
		tasks: () => [
			{
				taskId: "t1",
				namespace: "",
				node: "think",
				step: 1,
				input: { draft: "" },
				result: { answer: "yes", draft: "a long draft text" },
			},
		],
		schemas: () => ({
			state_schema: { properties: {} },
			input_schema: { properties: { question: {} } },
			output_schema: { properties: { answer: {} } },
		}),
		runsOfThread: () => [
			{
				graphId: "g",
				name: "r1",
				threadId: "t",
				status: "success",
				startedAt: "2026-12-06T12:00:00Z",
				calls: 1,
				tokens: null,
				costUsd: null,
			},
		],
		threadOf: () => ({ graphId: "g", threadId: "t" }),
		modelCallSteps: () => [{ node: "think", step: 1 }],
	};

	test("tiers: output or model-read first, then input, then the rest as other, by size within; subgraph lines ranked under their node", () => {
		const read = StateReading.ranked(ranking, { graphId: "g", name: "r1" });
		expect(read.changes.map((each) => [each.channel, each.tier])).toEqual([
			["draft", "read"],
			["answer", "read"],
			["question", "input"],
			["big", "other"],
			["scratch", "other"],
		]);
		expect(read.subgraphs.map((each) => [each.subgraph, each.channel])).toEqual(
			[
				["sub", "notes"],
				["sub", "scratch"],
			],
		);
		expect(read.subgraphs[0]?.shape).toEqual({
			shape: "appended",
			items: ["b"],
		});
	});

	test("a thread's first run is seeding, the next is not", () => {
		const turn1 = StateReading.ranked(agent, {
			graphId: "agent_py",
			name: "r1",
		});
		expect(turn1.seeding?.channels).toBeGreaterThan(0);
		expect(
			StateReading.ranked(agent, { graphId: "agent_py", name: "r2" }).seeding,
		).toBeNull();
	});
});

describe("diff shapes (graph-bench-large-state#D2)", () => {
	test("a list that only grew is appended", () => {
		expect(diffShapeOf([{ id: 1 }], [{ id: 1 }, { id: 2 }])).toEqual({
			shape: "appended",
			items: [{ id: 2 }],
		});
	});

	test("a keyed list is a keyed table; an item without id is matched by value", () => {
		const shape = diffShapeOf(
			[{ id: "a", v: 1 }, { id: "b" }, { id: "c" }, { note: "loose" }],
			[{ id: "a", v: 2 }, { id: "c" }, { note: "loose" }, { note: "new" }],
		);
		expect(shape).toEqual({
			shape: "keyed",
			keyedBy: "id",
			rows: [
				{ key: "[id=b]", how: "removed", old: { id: "b" }, new: undefined },
				{
					key: "[id=a]",
					how: "changed",
					old: { id: "a", v: 1 },
					new: { id: "a", v: 2 },
				},
				{ key: null, how: "added", old: undefined, new: { note: "new" } },
			],
		});
	});

	test("a long text diffs by sentence, kept sentences as same", () => {
		const before = `${"Intro sentence. ".repeat(14)}Old ending.`;
		const after = `${"Intro sentence. ".repeat(14)}New ending. Extra line.\n`;
		const shape = diffShapeOf(before, after);
		expect(shape.shape).toBe("text");
		if (shape.shape !== "text") return;
		expect(shape.segments.map((each) => each.how)).toEqual([
			"same",
			"added",
			"removed",
		]);
		expect(shape.segments[0]?.text).toBe("Intro sentence. ".repeat(14));
		expect(shape.segments[2]?.text).toBe("Old ending.");
	});

	test("an object's keys; a scalar old → new", () => {
		expect(diffShapeOf({ a: 1, b: 2 }, { a: 1, b: 3, c: 4 })).toEqual({
			shape: "keys",
			keys: [
				{ key: "b", how: "changed", old: 2, new: 3 },
				{ key: "c", how: "added", old: undefined, new: 4 },
			],
		});
		expect(diffShapeOf("short", "other")).toEqual({
			shape: "scalar",
			old: "short",
			new: "other",
		});
	});
});
