// What the State page draws: the run's root steps in order, and one row per channel: what the run did to it, at which
// steps, and its value at the step shown. A subgraph's channel is a row of its own, its writes at the root step the
// subgraph ran in. All of it from the run's state view and one snapshot.
import {
	type ChannelSchemaItem,
	type ChannelWrite,
	type MismatchItem,
	pathChangesOf,
	type RangeState,
	type RangeStateChange,
	type RankedChange,
	type RankedSubgraphChange,
	type RunStateView,
	type SnapshotRow,
	type StateViewChange,
	type StateViewRun,
	type StateViewStep,
} from "@graph-bench/contracts";
import { taskNodeOf } from "../calls";
import { badgeOf } from "./changes/changes-ranking";

export interface RootStep {
	step: StateViewStep;
	/** The subgraph steps that ran inside it. */
	inner: StateViewStep[];
}

/** The run's own steps, each with the subgraph steps that ran inside it (the bench says which, by `rootStep`). */
export function rootStepsOf(
	run: Pick<StateViewRun, "steps"> | undefined,
): RootStep[] {
	if (!run) return [];
	const roots = run.steps
		.filter((step) => !step.namespace)
		.map((step) => ({ step, inner: [] as StateViewStep[] }));
	for (const step of run.steps)
		if (step.namespace)
			roots.find((root) => root.step.step === step.rootStep)?.inner.push(step);
	return roots;
}

/** Where one of this run's writes of a channel stands: the run's step, the node as Graph names it, and its task. */
export interface WriteSpot {
	/** The run's own step: the one the node ran in, a subgraph's write included. */
	step: number;
	/** `research:think`; none when the write has no writer. */
	node: string | null;
	/** Known for a subgraph's write, whose step lists its task; a run's own write leaves it to the step. */
	taskId?: string;
}

/**
 * A subgraph's write carries the subgraph's own step number and its node's bare name; its address names the subgraph's
 * step, which `rootStepsOf` holds in the step its node ran in.
 */
export function writeSpotOf(write: ChannelWrite, steps: RootStep[]): WriteSpot {
	for (const root of steps) {
		const inner = root.inner.find((each) => each.address === write.address);
		if (!inner) continue;
		return {
			step: root.step.step,
			node: write.writer
				? taskNodeOf({ namespace: inner.namespace, node: write.writer })
				: null,
			taskId: inner.tasks.find((task) => task.node === write.writer)?.taskId,
		};
	}
	return { step: write.step, node: write.writer };
}

/** A node as a person reads it: the graph's own first step is `start`, in this run's list and another's alike. */
export const nodeWordsOf = (node: string | null): string =>
	(node ?? "unknown").replace("__start__", "start");

/** Every write of a channel this run made at one of its steps: its own node's, or a subgraph's node's inside it. */
export function writesAtStep(
	writes: ChannelWrite[],
	run: string,
	steps: RootStep[],
	step: number,
): { write: ChannelWrite; spot: WriteSpot }[] {
	return writes.flatMap((write) => {
		if (write.run !== run) return [];
		const spot = writeSpotOf(write, steps);
		return spot.step === step ? [{ write, spot }] : [];
	});
}

/** What marks the value after a pressed step: its one write's change; with none or several, nothing, the value being the result of them all. */
export const shapeMarkedAtStep = (
	writes: ChannelWrite[],
): ChannelWrite["shape"] | undefined =>
	writes.length === 1 ? writes[0]?.shape : undefined;

/** The nodes a step ran, said for a person: `input` before the run, `start` for the graph's own first step. */
export const stepWords = (step: StateViewStep): string =>
	step.source === "input"
		? "input"
		: [...new Set(step.nodes)].join(", ").replaceAll("__start__", "start") ||
			"—";

export interface ChannelRow {
	key: string;
	channel: string;
	/** The subgraph it is a channel of: `scout`. */
	subgraph?: string;
	declared?: ChannelSchemaItem;
	/** The run's change to it, shaped; absent when the run left it as it was. */
	change?: RankedChange & Partial<Pick<RangeStateChange, "first" | "paths">>;
	subgraphChange?: RankedSubgraphChange;
	/** Its value before the run and after it. */
	values?: StateViewChange;
	/** Indexes into the root steps: those that wrote it. */
	writtenAt: number[];
	writers: string[];
	/** Its value at the step shown. */
	snapshot?: SnapshotRow;
	misfits: MismatchItem[];
	/** A subgraph's channel: each value it was given, and the run's step that held the subgraph. */
	innerWrites: { at: number; write: StateViewChange }[];
}

/** A channel's value after a step (none: at the run's end), or why there is none to show. */
type ValueThen =
	| { value: unknown }
	| { none: "not written yet" | "not written" | "not kept per step" };

export function valueThenOf(row: ChannelRow, stepAt?: number): ValueThen {
	const later = row.writtenAt.some((at) => stepAt !== undefined && at > stepAt);
	const before = row.writtenAt.some(
		(at) => stepAt === undefined || at <= stepAt,
	);
	if (row.subgraph) {
		const last = row.innerWrites.findLast(
			({ at }) => stepAt === undefined || at <= stepAt,
		);
		if (last) return { value: last.write.new };
		return { none: before ? "not kept per step" : "not written yet" };
	}
	if (row.snapshot && row.snapshot.value !== undefined)
		return { value: row.snapshot.value };
	return { none: later ? "not written yet" : "not written" };
}

export const valueThenWords = (then: ValueThen): string =>
	"none" in then ? then.none : valueBrief(then.value);

/** The graph's channels as declared, and where the run's end does not hold to them. */
type Declared = Pick<RunStateView, "channels" | "mismatches">;
/** What a run did to its state. */
export type StateOfRun = Pick<
	StateViewRun,
	"steps" | "ranked" | "rankedSubgraphs" | "changes"
>;

const misfitsOf = (view: Declared, channel: string) =>
	view.mismatches.filter(
		(mismatch) =>
			mismatch.path === channel ||
			mismatch.path.startsWith(`${channel}.`) ||
			mismatch.path.startsWith(`${channel}[`),
	);

export function channelRowsOf(
	view: Declared,
	run: StateOfRun,
	steps: RootStep[],
	snapshot: SnapshotRow[],
): ChannelRow[] {
	const rankOf = new Map(
		run.ranked.map((change, index) => [change.channel, index]),
	);
	const channels = [
		...new Set([
			...run.ranked.map((change) => change.channel),
			...snapshot.map((row) => row.channel),
			...view.channels.map((each) => each.channel),
		]),
	];
	const own = channels.map((channel): ChannelRow => {
		const writes = steps.flatMap((root, index) =>
			root.step.changes
				.filter((change) => change.channel === channel)
				.map((change) => ({ index, writer: change.writer })),
		);
		return {
			key: channel,
			channel,
			declared: view.channels.find((each) => each.channel === channel),
			change: run.ranked[rankOf.get(channel) ?? -1],
			values: run.changes.find((each) => each.channel === channel),
			writtenAt: writes.map((write) => write.index),
			writers: [...new Set(writes.flatMap((write) => write.writer ?? []))],
			snapshot: snapshot.find((row) => row.channel === channel),
			misfits: misfitsOf(view, channel),
			innerWrites: [],
		};
	});
	const inner = run.rankedSubgraphs.map((change): ChannelRow => {
		const innerWrites = steps.flatMap((root, at) =>
			root.inner
				.filter((step) => step.namespace === change.namespace)
				.flatMap((step) =>
					step.changes
						.filter((each) => each.channel === change.channel)
						.map((write) => ({ at, write })),
				),
		);
		return {
			key: `${change.namespace}:${change.channel}`,
			channel: change.channel,
			subgraph: change.subgraph,
			subgraphChange: change,
			writtenAt: [...new Set(innerWrites.map(({ at }) => at))],
			writers: change.writers.map((writer) => writer.node),
			misfits: [],
			innerWrites,
		};
	});
	return [...own, ...inner];
}

const BRIEF_CHARS = 120;

/** A value on one line: text as it reads, a list or an object by what it holds. */
export function valueBrief(value: unknown): string {
	if (value === undefined) return "not written";
	if (typeof value === "string") {
		const line = value.replace(/\s+/g, " ").trim();
		return line.length > BRIEF_CHARS ? `${line.slice(0, BRIEF_CHARS)}…` : line;
	}
	if (Array.isArray(value))
		return `${value.length} ${value.length === 1 ? "item" : "items"}`;
	if (value && typeof value === "object") {
		const keys = Object.keys(value);
		return `${keys.length} ${keys.length === 1 ? "key" : "keys"}: ${keys.join(", ")}`;
	}
	return JSON.stringify(value) ?? "absent";
}

/** The first place that changed, and what became of it; none where items only came or went, which are counted. */
export function placeOf(
	change:
		| Pick<NonNullable<ChannelRow["change"]>, "shape" | "first" | "paths">
		| undefined,
): { path: string; did: string } | undefined {
	if (!change) return undefined;
	const { shape, first, paths = 0 } = change;

	const isCounted =
		shape.shape === "appended" ||
		(shape.shape === "keyed" &&
			shape.rows.every(({ how }) => how !== "changed"));
	if (!first || isCounted) return undefined;
	const side = (value: unknown) => JSON.stringify(value);
	const did = !("old" in first)
		? `added ${side(first.new)}`
		: !("new" in first)
			? `removed ${side(first.old)}`
			: `${side(first.old)} → ${side(first.new)}`;
	return {
		path: first.path,
		did: paths > 1 ? `${did} · ${paths - 1} more` : did,
	};
}

/**
 * What the run did to a channel, in the fewest words: its end against its start. Where it held nothing before, the
 * value it was left with, however many writes it took: the writes themselves are in the pane.
 */
export function changeBrief(row: ChannelRow): string | undefined {
	if (row.change && row.values && row.values.old == null)
		return valueBrief(row.values.new);
	const place = placeOf(row.change);
	if (place) return `${place.path} ${place.did}`.trim();
	if (row.change) return badgeOf(row.change.shape);
	if (!row.subgraphChange) return undefined;
	const first = row.innerWrites[0]?.write;
	const last = row.innerWrites.at(-1)?.write;
	if (last && first?.old == null) return valueBrief(last.new);
	const [changed, ...others] = pathChangesOf(first?.old, last?.new);
	const inside =
		changed &&
		placeOf({
			shape: row.subgraphChange.shape,
			first: {
				path: changed.path,
				...(changed.how !== "added" && { old: changed.old }),
				...(changed.how !== "removed" && { new: changed.now }),
			},
			paths: others.length + 1,
		});
	return inside
		? `${inside.path} ${inside.did}`.trim()
		: badgeOf(row.subgraphChange.shape);
}

/** A row's words and its pane's, the same: at a step the value then, at the end what the run did. */
export function wordsOf(row: ChannelRow, stepAt?: number): string {
	const value = valueThenWords(valueThenOf(row, stepAt));
	return stepAt === undefined ? (changeBrief(row) ?? value) : value;
}

/** The channels the run left alone, the last of its groups; with no step kept, only that they ended as they were given. */
export const NOT_WRITTEN = "not written by this run";
export const NOT_CHANGED = "not changed by this run";
/** What it gave back was not kept: what came in, and no word of a change. */
export const CAME_IN = "came in, the end not recorded";

/** Changed first, as the bench ranks them; what no model call read after; inside the subgraphs; then what ended as it began. */
export function groupsOf(
	rows: ChannelRow[],
	/** With no step, what a call read and what was written are not known; with no end, nor what changed. */
	kept: Pick<RangeState, "stepsRecorded" | "endRecorded">,
): { title?: string; rows: ChannelRow[] }[] {
	if (!kept.endRecorded)
		return rows.length > 0 ? [{ title: CAME_IN, rows }] : [];
	if (!kept.stepsRecorded)
		return [
			{ rows: rows.filter(({ change }) => change) },
			{ title: NOT_CHANGED, rows: rows.filter(({ change }) => !change) },
		].filter((group) => group.rows.length > 0);
	const own = rows.filter((row) => !row.subgraph);
	const still = own.filter((row) => !row.change);
	const groups = [
		{ rows: own.filter((row) => row.change && row.change.tier !== "other") },
		{
			title: "read by no model call, and not an output",
			rows: own.filter((row) => row.change?.tier === "other"),
		},
		{
			title: "inside subgraphs",
			rows: rows.filter((row) => row.subgraph),
		},
		{
			title: "written, and at the end what it was before the run",
			rows: still.filter((row) => row.writtenAt.length > 0),
		},
		{
			title: NOT_WRITTEN,
			rows: still.filter((row) => row.writtenAt.length === 0),
		},
	];
	return groups.filter((group) => group.rows.length > 0);
}
