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
		const [first, second] = shown.text.split("g/r2  run 2 of its thread");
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

	test("--channel: a checkpoint the history repeats counts once, so each write shows once", () => {
		const repeated: StateSource = {
			...twoRuns,
			checkpoints: (run) => {
				const held = twoRuns.checkpoints(run);
				return [...held, ...held];
			},
		};
		const writes = (
			StateAnswers.channelLog(context, repeated, thread, "draft", {}).data as {
				items: ChannelWrite[];
			}
		).items;
		expect(writes.map((each) => each.address)).toEqual(
			(
				StateAnswers.channelLog(context, twoRuns, thread, "draft", {}).data as {
					items: ChannelWrite[];
				}
			).items.map((each) => each.address),
		);
	});
});

describe("a channel's log reads clean (T8: field-3, field-4, V1-m2)", () => {
	const inNamespace = (
		namespace: string,
		step: number,
		source: string,
		values: Record<string, unknown>,
	): CheckpointState => ({
		checkpointId: `${namespace}#${step}`,
		parentId: null,
		namespace,
		step,
		source,
		next: [],
		values,
	});
	const subgraphSource: StateSource = {
		...rankingSource,
		checkpoints: () => [
			checkpointAt(-1, { question: "q" }),
			// the subgraph's input only copies what its parent holds; `extra` is absent in the parent
			inNamespace("sub:abcdef12", -1, "input", { question: "q", extra: null }),
			inNamespace("sub:abcdef12", 0, "loop", {
				question: "q",
				extra: null,
				notes: ["a"],
			}),
			checkpointAt(1, { question: "q", extra: "x", notes: ["a"] }),
		],
		tasks: () => [],
	};
	const logOf = (channel: string) =>
		(
			StateAnswers.channelLog(context, subgraphSource, thread, channel, {})
				.data as { items: ChannelWrite[] }
		).items;

	test("a subgraph's copy-only input is folded out of the log", () => {
		expect(logOf("question").map((each) => each.address)).toEqual([
			"g/r1/state@-1",
		]);
		expect(logOf("extra").map((each) => each.address)).toEqual([
			"g/r1/state@1",
		]);
	});

	test("a subgraph's own write names the subgraph's node, never ?", () => {
		const [write] = logOf("notes");
		expect(write?.writer).toBe("sub");
	});

	test("only the thread's input step seeds: a first run's later writes are changes", () => {
		expect(logOf("question")[0]?.seed).toBe(true);
		expect(logOf("extra")[0]?.seed).toBe(false);
	});

	test("an unknown channel is refused with the closest name, exit 2, for the log and --changed", () => {
		const log = StateAnswers.channelLog(
			context,
			subgraphSource,
			thread,
			"quesion",
			{},
		);
		expect(log.exit).toBe(2);
		expect(log.text).toContain("did you mean question?");
		const changedPath = StateAnswers.changed(
			context,
			subgraphSource,
			thread,
			"nope",
			{},
		);
		expect(changedPath.exit).toBe(2);
		expect(changedPath.text).toContain("its channels: ");
	});
});

describe("the thread view lists every run (T8: V1-2)", () => {
	const names = ["r1", "r2", "r3", "r4", "r5"];
	const heavy = (turn: number) => ({
		question: "q",
		big: `${"B".repeat(3_000)}${turn}`,
		items: Array.from({ length: 40 }, (_, index) => ({
			id: `${turn}-${index}`,
			v: "x".repeat(60),
		})),
	});
	const fiveRuns: StateSource = {
		...rankingSource,
		checkpoints: (run) => {
			const turn = names.indexOf(run.name) + 1;
			return [
				checkpointAt(-1, turn === 1 ? {} : heavy(turn - 1)),
				checkpointAt(1, heavy(turn)),
			];
		},
		runsOfThread: () =>
			names.map((name) => ({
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

	test("5 runs with heavy changes all appear, the --json items slim", () => {
		const shown = StateAnswers.thread(context, fiveRuns, thread, {});
		const data = shown.data as {
			items: ThreadRunItem[];
			truncated: unknown;
		};
		expect(data.items).toHaveLength(5);
		expect(data.truncated).toBeNull();
		for (const name of names) expect(shown.text).toContain(`g/${name}  run `);
		expect(JSON.stringify(data.items).length).toBeLessThan(6_000);
		expect(data.items[1]?.changes[0]).toHaveProperty("shapeKind");
	});
});

describe("a channel's log counts real writes only (field-017#D14: the field project's repeated conversation)", () => {
	const at = (
		namespace: string,
		step: number,
		source: string,
		conversation: string[],
	): CheckpointState => ({
		checkpointId: `${namespace}#${step}`,
		parentId: null,
		namespace,
		step,
		source,
		next: [],
		values: { conversation },
	});
	const onThread = (name: string) => ({
		graphId: "g",
		name,
		threadId: "t",
		status: "success",
		startedAt: "2026-12-06T12:00:00Z",
		calls: 1,
		tokens: null,
		costUsd: null,
	});
	// each run seeds a subgraph, and a subgraph of that one, with the parent's unchanged conversation
	const seededEachRun: StateSource = {
		...rankingSource,
		runsOfThread: () => ["r1", "r2"].map(onThread),
		checkpoints: (run) =>
			run.name === "r1"
				? [
						at("", -1, "input", []),
						at("sub:a1", -1, "input", []),
						at("sub:a1", 0, "loop", ["p1"]),
						at("", 1, "loop", ["p1"]),
					]
				: [
						// the seeds listed ahead of the root input that wrote what they copy
						at("sub:a2", -1, "input", ["p1", "p2"]),
						at("sub:a2|inner:b2", -1, "input", ["p1", "p2"]),
						at("", -1, "input", ["p1", "p2"]),
						at("sub:a2", 0, "loop", ["p1", "p2", "p3"]),
						at("", 1, "loop", ["p1", "p2", "p3"]),
					],
		tasks: () => [],
	};
	const logText = () =>
		StateAnswers.channelLog(context, seededEachRun, thread, "conversation", {});

	test("a subgraph's seed, nested ones too, is no write: the rows are the real writes, in step order (the parent's hand-back of the subgraph's write, D15, is not one)", () => {
		const writes = (logText().data as { items: ChannelWrite[] }).items;
		expect(writes.map((each) => each.address)).toEqual([
			"g/r1/state@-1",
			"g/r1/state@-1/ns:sub@0",
			"g/r2/state@-1",
			"g/r2/state@-1/ns:sub@0",
		]);
		expect(writes.map((each) => each.turn)).toEqual([1, 1, 2, 2]);
	});

	test("no row's label is empty, a list set empty included", () => {
		const lines = logText().text.split("\n");
		for (const line of lines) expect(line).not.toMatch(/keyed by value: *$/);
		const [seed] = (logText().data as { items: ChannelWrite[] }).items;
		expect(seed?.summary).not.toBe("");
	});
});

describe("a subgraph's hand-back is counted once, at its origin (field-017#D15: the field project's thread of 25 writes)", () => {
	const at = (
		namespace: string,
		step: number,
		source: string,
		conversation: string[],
	): CheckpointState => ({
		checkpointId: `${namespace}#${step}`,
		parentId: null,
		namespace,
		step,
		source,
		next: [],
		values: { conversation },
	});
	const onThread = (name: string) => ({
		graphId: "g",
		name,
		threadId: "t",
		status: "success",
		startedAt: "2026-12-06T12:00:00Z",
		calls: 1,
		tokens: null,
		costUsd: null,
	});
	// enter appends X, the subgraph offer_phase starts from a copy of it and writes Y, offer_phase's return hands Y back
	const handBack: StateSource = {
		...rankingSource,
		runsOfThread: () => ["r1", "r2"].map(onThread),
		checkpoints: (run) =>
			run.name === "r1"
				? [
						at("", -1, "input", []),
						at("", 1, "loop", ["X"]),
						at("offer_phase:a1", -1, "input", ["X"]),
						at("offer_phase:a1", 0, "loop", ["X", "Y"]),
						at("", 3, "loop", ["X", "Y"]),
					]
				: [
						at("", -1, "input", ["X", "Y"]),
						at("", 1, "loop", ["X", "Y", "Z"]),
						// the subgraph's own state lacks X: its start appends Z, an item the parent holds, to what it kept
						at("offer_phase:a2", -1, "input", ["Y", "Z"]),
						at("offer_phase:a2", 0, "loop", ["Y", "Z", "Q"]),
						at("", 3, "loop", ["X", "Y", "Z", "Q"]),
					],
		tasks: () => [],
	};
	const answer = () =>
		StateAnswers.channelLog(context, handBack, thread, "conversation", {});

	test("each item is one row, at its origin, in step order: the subgraph's copy and the hand-back are not rows", () => {
		const writes = (answer().data as { items: ChannelWrite[] }).items;
		expect(writes.map((each) => [each.address, each.value])).toEqual([
			["g/r1/state@-1", []],
			["g/r1/state@1", ["X"]],
			["g/r1/state@1/ns:offer_phase@0", ["X", "Y"]],
			["g/r2/state@1", ["X", "Y", "Z"]],
			["g/r2/state@1/ns:offer_phase@0", ["Y", "Z", "Q"]],
		]);
	});

	test("--changed still lists the hand-back, marked", () => {
		const shown = StateAnswers.changed(
			context,
			handBack,
			thread,
			"conversation",
			{},
		);
		expect(shown.text).toContain("handed back from offer_phase");
	});
});

describe("the field project's real thread: every write once, in step order (field-017#D15, T7)", () => {
	const checkpoint = (
		id: string,
		namespace: string,
		step: number,
		source: string,
		conversation: string[],
	): CheckpointState => ({
		checkpointId: id,
		parentId: null,
		namespace,
		step,
		source,
		next: [],
		values: { conversation },
	});
	const onThread = (name: string) => ({
		graphId: "g",
		name,
		threadId: "t",
		status: "success",
		startedAt: "2026-12-06T12:00:00Z",
		calls: 1,
		tokens: null,
		costUsd: null,
	});
	const realThread: StateSource = {
		...rankingSource,
		runsOfThread: () => ["q1", "q2"].map(onThread),
		checkpoints: (run) =>
			run.name === "q1"
				? [
						// the stream: the seed, enter, the subgraph's copy and its own write, its hand-back
						checkpoint("s-1", "", -1, "input", []),
						checkpoint("s1", "", 1, "loop", ["X"]),
						checkpoint("n0", "offer_phase:a1", -1, "input", ["X"]),
						checkpoint("n2", "offer_phase:a1", 2, "loop", ["X", "Y"]),
						checkpoint("s3", "", 3, "loop", ["X", "Y"]),
						// the thread's history, root checkpoints again under other ids, its seed opening the second copy
						checkpoint("h-1", "", -1, "input", []),
						checkpoint("h1", "", 1, "loop", ["X"]),
						checkpoint("h3", "", 3, "loop", ["X", "Y"]),
					]
				: [
						// the stream joined late: the inbox step and a later one first, the earlier history after them
						checkpoint("s1", "", 1, "loop", ["X", "Y", "I"]),
						checkpoint("s3", "", 3, "loop", ["X", "Y", "I", "J"]),
						checkpoint("h-1", "", -1, "input", ["X", "Y"]),
						checkpoint("h1", "", 1, "loop", ["X", "Y", "I"]),
					],
		tasks: () => [],
	};
	const logOf = () =>
		(
			StateAnswers.channelLog(context, realThread, thread, "conversation", {})
				.data as { items: ChannelWrite[] }
		).items;

	test("each write is one row: no copy, no hand-back, no second block; the order is the steps'", () => {
		expect(logOf().map((each) => [each.run, each.address, each.value])).toEqual(
			[
				["q1", "g/q1/state@-1", []],
				["q1", "g/q1/state@1", ["X"]],
				["q1", "g/q1/state@1/ns:offer_phase@2", ["X", "Y"]],
				["q2", "g/q2/state@1", ["X", "Y", "I"]],
				["q2", "g/q2/state@3", ["X", "Y", "I", "J"]],
			],
		);
	});

	test("no address is listed twice", () => {
		const addresses = logOf().map((each) => each.address);
		expect(new Set(addresses).size).toBe(addresses.length);
	});
});
