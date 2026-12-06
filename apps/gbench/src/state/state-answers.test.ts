// The CLI's state answers follow the readings (graph-bench-large-state#D4): `--state` ranked with `--all`, `--changed`
// in D2's shapes, the thread view's ranked changes and seeding, a channel's log.
import { describe, expect, test } from "bun:test";
import type {
	ChannelWrite,
	PathChangeItem,
	RankedChange,
	ThreadRunItem,
} from "@graph-bench/contracts";
import { StateAnswers } from "./state-answers";
import { rankingSource } from "./state-fixtures.test-support";
import type { CheckpointState, StateSource } from "./state-source";

const context = { records: { project: { name: "demo" } } };
const r1 = { graphId: "g", name: "r1" };
const thread = { graphId: "g", threadId: "t" };

const checkpointAt = (
	step: number,
	values: Record<string, unknown>,
): CheckpointState => ({
	checkpointId: `#${step}`,
	parentId: null,
	namespace: "",
	step,
	source: step < 0 ? "input" : "loop",
	next: [],
	values,
});

const longText = (ending: string) =>
	`${"A kept sentence. ".repeat(14)}${ending}`;

/** One step by `w` that changes a value of every D2 shape. */
const shapes: StateSource = {
	...rankingSource,
	checkpoints: () => [
		checkpointAt(-1, {
			list: [1],
			records: [{ id: "a", v: 1 }, { id: "b" }],
			text: longText("Old end."),
			object: { a: 1 },
			count: 1,
		}),
		checkpointAt(1, {
			list: [1, 2],
			records: [{ id: "a", v: 2 }],
			text: longText("New end."),
			object: { a: 1, b: 2 },
			count: 2,
		}),
	],
	tasks: () => [
		{
			taskId: "t1",
			namespace: "",
			node: "w",
			step: 1,
			input: {},
			result: { list: [2], records: [], text: "", object: {}, count: 2 },
		},
	],
};

const changedAt = (path: string) => {
	const shown = StateAnswers.changed(context, shapes, r1, path, {});
	const items = (shown.data as { items: PathChangeItem[] }).items;
	const lines = shown.text
		.split("\n")
		.filter((line) => line.includes(`state@1:${path}`));
	return { item: items.find((each) => each.step === 1), lines };
};

describe("--state ranked (graph-bench-large-state#D1, #D4)", () => {
	test("the summary lists read and input channels first; other ones fold into one line that --all unfolds", () => {
		const shown = StateAnswers.steps(context, rankingSource, r1, {});
		const data = shown.data as {
			changed: RankedChange[];
			otherChanged?: number;
		};
		expect(data.changed.map((each) => each.channel)).toEqual([
			"draft",
			"answer",
			"question",
		]);
		expect(data.otherChanged).toBe(2);
		expect(shown.text).toContain(
			"+2 other channels changed (not read by a model call, not an output): gbench show g/r1 --state --all",
		);
		const all = StateAnswers.steps(context, rankingSource, r1, { all: true });
		const allData = all.data as {
			changed: RankedChange[];
			otherChanged?: number;
		};
		expect(allData.changed.map((each) => each.channel)).toEqual([
			"draft",
			"answer",
			"question",
			"big",
			"scratch",
		]);
		expect(allData.otherChanged).toBeUndefined();
		expect(all.text).toContain("scratch: ");
		expect(all.text).not.toContain("other channels changed");
	});
});

describe("--changed in D2's shapes (graph-bench-large-state#D2, #D4)", () => {
	test("a list that only grew: appended, each item its address", () => {
		const { item, lines } = changedAt("list");
		expect(item?.shape).toEqual({ shape: "appended", items: [2] });
		expect(lines[0]).toContain("appended 1");
		expect(lines[1]).toMatch(/^ {2}g\/r1\/state@1:list {2}\+ 2$/);
	});

	test("a keyed list: a keyed table by id, a removed item by its key alone", () => {
		const { item, lines } = changedAt("records");
		expect(item?.shape.shape).toBe("keyed");
		expect(lines[0]).toContain("keyed by id: 1 removed, 1 changed");
		expect(lines.join("\n")).toContain("-[id=b]");
		expect(lines.join("\n")).toContain('~[id=a] {"id":"a","v":2}');
	});

	test("a long text: by sentence, only the changed passages", () => {
		const { item, lines } = changedAt("text");
		expect(item?.shape.shape).toBe("text");
		expect(lines[0]).toContain("text: 2 passages changed");
		expect(lines.join("\n")).toContain("+ New end.");
		expect(lines.join("\n")).toContain("- Old end.");
		expect(lines.join("\n")).not.toContain("A kept sentence");
	});

	test("an object: its keys; a scalar: old → new", () => {
		const object = changedAt("object");
		expect(object.item?.shape.shape).toBe("keys");
		expect(object.lines[0]).toContain("keys: +b");
		const count = changedAt("count");
		expect(count.item?.shape).toEqual({ shape: "scalar", old: 1, new: 2 });
		expect(count.lines[0]).toContain("1 → 2");
	});
});

describe("the thread view and a channel's log (graph-bench-large-state#D3, #D4)", () => {
	const firstRunEnd = rankingSource.checkpoints(r1).at(-1)?.values ?? {};
	const twoRuns: StateSource = {
		...rankingSource,
		// the second run starts where the first ended, then rewrites draft and scratch
		checkpoints: (run) =>
			run.name === "r1"
				? rankingSource.checkpoints(run)
				: [
						checkpointAt(-1, firstRunEnd),
						checkpointAt(1, {
							...firstRunEnd,
							draft: "a second draft",
							scratch: 100,
						}),
					],
		runsOfThread: () =>
			["r1", "r2"].map((name) => ({
				graphId: "g",
				name,
				threadId: "t",
				status: "success",
				startedAt: "2026-12-06T12:00:00Z",
				calls: 1,
				tokens: null,
				costUsd: null,
			})),
	};

	test("the first run reads as seeding; a later run lists its ranked changes", () => {
		const shown = StateAnswers.thread(context, twoRuns, thread, {});
		const items = (shown.data as { items: ThreadRunItem[] }).items;
		expect(items[0]?.seeding).not.toBeNull();
		expect(items[1]?.seeding).toBeNull();
		expect(items[1]?.changes[0]?.tier).toBe("read");
		const [first, second] = shown.text.split("g/r2  turn 2");
		expect(first).toMatch(/ {2}started with \d+ channels/);
		expect(second).toContain("  draft: ");
		expect(second).toContain("+1 other channel changed");
	});

	test("--channel: every write of the channel, run, writer@step, address, change", () => {
		const shown = StateAnswers.channelLog(
			context,
			twoRuns,
			thread,
			"draft",
			{},
		);
		const writes = (shown.data as { items: ChannelWrite[] }).items;
		expect(writes.map((each) => each.run)).toEqual(["r1", "r2"]);
		const heads = shown.text
			.split("\n")
			.filter((line) => line.startsWith("g/r"));
		expect(heads).toHaveLength(2);
		expect(heads[0]).toMatch(/^g\/r1\/state@1:draft {2}r1 {2}think@1 {2}/);
		expect(shown.text).toContain(
			"address: gbench://demo/g/thread:t/state:draft",
		);
	});
});
