import { describe, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import agentTurn1 from "./fixtures/agent_py.turn1.json";
import agentTurn2 from "./fixtures/agent_py.turn2.json";
import nestedJs from "./fixtures/nested_js.run.json";
import nestedPy from "./fixtures/nested_py.run.json";
import { StateAnswers } from "./state-answers";
import {
	type CapturedRun,
	capturedSource,
} from "./state-fixtures.test-support";
import { StateReading } from "./state-reading";

const context = { records: { project: { name: "demo" } } };
const nested = capturedSource([nestedPy as unknown as CapturedRun]);
const r1 = { graphId: "nested_py", name: "r1" };
const agent = capturedSource([
	agentTurn1,
	agentTurn2,
] as unknown as CapturedRun[]);

describe("state of nested_py", () => {
	test("--state: one line per step, each its address, writers from task results, the subgraph's steps addressed", () => {
		const shown = StateAnswers.steps(context, nested, r1, {});
		expect(shown.exit).toBe(EXIT.done);
		const lines = shown.text
			.split("\n")
			.filter((line) => !line.startsWith(" "));
		expect(
			lines
				.slice(1, -1)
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
