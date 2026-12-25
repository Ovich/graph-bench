// Where a write of a parent's channel stands when subgraph tasks made it (US6, D17): the run's step its node ran in, its
// node as Graph names it, its own task; a write of the run's own node is as it was.
import { expect, test } from "bun:test";
import type {
	ChannelWrite,
	StateViewRun,
	StateViewStep,
} from "@graph-bench/contracts";
import {
	CAME_IN,
	type ChannelRow,
	changeBrief,
	groupsOf,
	NOT_CHANGED,
	placeOf,
	rootStepsOf,
	shapeMarkedAtStep,
	writeSpotOf,
	writesAtStep,
} from "./state-rows";

const stepOf = (over: Partial<StateViewStep>): StateViewStep => ({
	address: "g/r/state@0",
	step: 0,
	rootStep: 0,
	namespace: "",
	source: "loop",
	nodes: [],
	next: [],
	checkpointId: "c",
	tasks: [],
	changes: [],
	...over,
});

const ids = ["aaaa1111", "bbbb2222", "cccc3333"];
/** `plan` at step 6, then three parallel `research` tasks at step 7, each running its own `think` inside, then `write`. */
const run = {
	steps: [
		stepOf({
			address: "g/r/state@6",
			step: 6,
			rootStep: 6,
			nodes: ["plan"],
			tasks: [{ taskId: "plan-task", node: "plan", wrote: [] }],
		}),
		...ids.map((id) =>
			stepOf({
				address: `g/r/state@6/ns:research@1#${id.slice(0, 4)}`,
				step: 1,
				rootStep: 7,
				namespace: `research:${id}`,
				nodes: ["think"],
				tasks: [{ taskId: `think-${id}`, node: "think", wrote: ["notes"] }],
			}),
		),
		stepOf({
			address: "g/r/state@7",
			step: 7,
			rootStep: 7,
			nodes: ["research", "research", "research"],
			tasks: ids.map((id) => ({
				taskId: id,
				node: "research",
				wrote: ["notes"],
			})),
		}),
	],
} as unknown as StateViewRun;
const steps = rootStepsOf(run);

test("a subgraph's steps go to the root step the bench says they ran in", () => {
	expect(steps.map((root) => root.inner.length)).toEqual([0, 3]);
});

const writeOf = (over: Partial<ChannelWrite>): ChannelWrite =>
	({
		run: "r",
		turn: 1,
		seed: false,
		writer: "think",
		...over,
	}) as ChannelWrite;

test("each parallel subgraph write leads to the run's step, its node on Graph and its own task", () => {
	for (const id of ids) {
		const spot = writeSpotOf(
			writeOf({
				address: `g/r/state@6/ns:research@1#${id.slice(0, 4)}`,
				step: 1,
			}),
			steps,
		);
		expect(spot).toEqual({
			step: 7,
			node: "research:think",
			taskId: `think-${id}`,
		});
	}
});

test("a write of the graph's own node stays at its own step, with no task of its own", () => {
	expect(
		writeSpotOf(
			writeOf({ address: "g/r/state@7", step: 7, writer: "research" }),
			steps,
		),
	).toEqual({ step: 7, node: "research" });
	expect(
		writeSpotOf(
			writeOf({ address: "g/r/state@6", step: 6, writer: "plan" }),
			steps,
		),
	).toEqual({ step: 6, node: "plan" });
});

test("the writes at a pressed step: the root's own, a subgraph's node's, and parallel ones, in the order served", () => {
	const root = writeOf({ address: "g/r/state@6", step: 6, writer: "plan" });
	const inner = ids.map((id) =>
		writeOf({
			address: `g/r/state@6/ns:research@1#${id.slice(0, 4)}`,
			step: 1,
		}),
	);
	const all = [
		root,
		...inner,
		writeOf({ run: "other", address: "x", step: 7 }),
	];
	expect(writesAtStep(all, "r", steps, 6).map(({ write }) => write)).toEqual([
		root,
	]);
	const parallel = writesAtStep(all, "r", steps, 7);
	expect(parallel.map(({ write }) => write)).toEqual(inner);
	expect(parallel.map(({ spot }) => spot.taskId)).toEqual(
		ids.map((id) => `think-${id}`),
	);
	expect(writesAtStep(all, "r", steps, 3)).toEqual([]);
});

test("the value after a pressed step is marked by its one write's change; with no write or several, not marked", () => {
	const shape = { kind: "list" } as unknown as ChannelWrite["shape"];
	const one = writeOf({ shape });
	expect(shapeMarkedAtStep([one])).toBe(shape);
	expect(shapeMarkedAtStep([])).toBeUndefined();
	expect(shapeMarkedAtStep([one, one])).toBeUndefined();
});

test("a run whose end was not kept never says a channel was not changed", () => {
	const rows = [{ channel: "topic" }] as unknown as ChannelRow[];
	const titles = (stepsRecorded: boolean, endRecorded: boolean) =>
		groupsOf(rows, { stepsRecorded, endRecorded }).map(({ title }) => title);
	expect(titles(false, false)).toEqual([CAME_IN]);
	expect(titles(false, true)).toEqual([NOT_CHANGED]);
});

test("a changed value names the place that changed, before beside after; a list that only grew is counted", () => {
	const keyed = {
		shape: { shape: "keys", rows: [] },
		first: { path: "rows.q2.answer", old: null, new: "yes" },
		paths: 4,
	} as unknown as ChannelRow["change"];
	expect(placeOf(keyed)).toEqual({
		path: "rows.q2.answer",
		did: 'null → "yes" · 3 more',
	});
	const grown = {
		shape: { shape: "appended", items: [1] },
		first: { path: "[3]", new: "x" },
		paths: 1,
	} as unknown as ChannelRow["change"];
	expect(placeOf(grown)).toBeUndefined();
});

test("a subgraph's channel says which key changed, as the run's own does", () => {
	const brief = changeBrief({
		subgraph: "offer",
		subgraphChange: { shape: { shape: "object" } },
		innerWrites: [
			{
				at: 1,
				write: { old: { tone: "dry", size: 2 }, new: { tone: "dry", size: 3 } },
			},
			{
				at: 1,
				write: {
					old: { tone: "dry", size: 3 },
					new: { tone: "warm", size: 3 },
				},
			},
		],
	} as unknown as ChannelRow);
	expect(brief).toContain("tone");
	expect(brief).toContain("warm");
});
