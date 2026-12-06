// The six readings of a state (graph-bench-state §3): steps, a path's history, a text's first place, the check,
// the declared channels, a thread's runs. They read only the records, through `StateSource`.
import type { ChannelChange, ChannelSchemaItem } from "@graph-bench/contracts";
import { declaredTypeOf, type Mismatch, mismatchesOf } from "./state-check";
import { observedChange } from "./state-diff";
import {
	itemKeyOf,
	itemStepText,
	joinPath,
	sameValue,
	valueAt,
} from "./state-paths";
import type {
	CheckpointState,
	RunOnThread,
	RunRef,
	StateSource,
	TaskState,
	ThreadRef,
} from "./state-source";

export interface StepFilter {
	node?: string;
	/** "" the root only; undefined every namespace */
	namespace?: string;
}

export interface StateStep {
	/** `state@<n>` or `state@<n>/ns:<node>@<m>` (graph-bench-state#D18) */
	stepRef: string;
	checkpoint: CheckpointState;
	nodes: string[];
	/** each change with the channel's value before the step and after it */
	changes: (ChannelChange & {
		appended: unknown[];
		old: unknown;
		new: unknown;
	})[];
	tasks: TaskState[];
}

export interface PathChange {
	run: RunRef;
	turn: number;
	stepRef: string;
	step: number;
	writer: string | null;
	change: ChannelChange["change"];
	old: unknown;
	new: unknown;
}

export interface PathHistory {
	path: string;
	changes: PathChange[];
	/** runs read, in order; with `since`, the last change before it is the last writer */
	lastBefore: PathChange | null;
}

export interface FoundAt {
	stepRef: string;
	step: number;
	path: string;
	excerpt: string;
}

export interface StepMismatch extends Mismatch {
	stepRef: string;
	step: number;
}

export type ChannelSchema = Omit<ChannelSchemaItem, "address">;

export interface ThreadRuns {
	thread: ThreadRef;
	runs: (RunOnThread & { turn: number; channelsChanged: string[] })[];
}

/** A subgraph's namespace `<node>:<task id>|…` as its node names. */
function namespaceNodes(namespace: string): string[] {
	return namespace
		? namespace.split("|").map((part) => part.split(":")[0] ?? part)
		: [];
}

/** The last root checkpoint of the turn before a run's on its thread: what its first checkpoint follows. */
function previousTurnEnd(
	source: StateSource,
	run: RunRef,
): CheckpointState | undefined {
	const thread = source.threadOf(run);
	if (!thread) return undefined;
	const turns = source.runsOfThread(thread);
	const at = turns.findIndex((each) => each.name === run.name);
	const before = at > 0 ? turns[at - 1] : undefined;
	return before
		? source
				.checkpoints(before)
				.filter((checkpoint) => !checkpoint.namespace)
				.at(-1)
		: undefined;
}

/** Every checkpoint of a run with its step address and the checkpoint it follows, the turn before's included. */
function orderedCheckpoints(source: StateSource, run: RunRef) {
	const checkpoints = source.checkpoints(run);
	let rootStep = -1;
	const byId = new Map(
		checkpoints.map((checkpoint) => [checkpoint.checkpointId, checkpoint]),
	);
	const lastOfNamespace = new Map<string, CheckpointState>();
	const previous = previousTurnEnd(source, run);
	if (previous) lastOfNamespace.set("", previous);
	return checkpoints.map((checkpoint) => {
		if (!checkpoint.namespace) rootStep = checkpoint.step;
		const nested = namespaceNodes(checkpoint.namespace).map(
			(node) => `/ns:${node}`,
		);
		const stepRef = checkpoint.namespace
			? `state@${rootStep}${nested.slice(0, -1).join("")}${nested.at(-1)}@${checkpoint.step}`
			: `state@${checkpoint.step}`;
		const before =
			(checkpoint.parentId ? byId.get(checkpoint.parentId) : undefined) ??
			lastOfNamespace.get(checkpoint.namespace);
		lastOfNamespace.set(checkpoint.namespace, checkpoint);
		return { checkpoint, stepRef, before };
	});
}

/** The run's input, the writer of an input checkpoint. */
const INPUT_WRITER = "input";

/** The task whose result wrote a channel at a checkpoint (graph-bench-state#D2); null when none says so. */
function writerOf(
	tasks: TaskState[],
	channel: string,
	checkpoint: CheckpointState,
): string | null {
	if (checkpoint.source === "input") return INPUT_WRITER;
	const wrote = tasks.find((task) => task.result && channel in task.result);
	if (wrote) return wrote.node;
	return tasks.length === 1 ? (tasks[0]?.node ?? null) : null;
}

function tasksAt(tasks: TaskState[], checkpoint: CheckpointState): TaskState[] {
	return tasks.filter(
		(task) =>
			task.namespace === checkpoint.namespace && task.step === checkpoint.step,
	);
}

function steps(
	source: StateSource,
	run: RunRef,
	filter: StepFilter = {},
): StateStep[] {
	const tasks = source.tasks(run);
	return orderedCheckpoints(source, run)
		.filter(
			({ checkpoint }) =>
				filter.namespace === undefined ||
				checkpoint.namespace === filter.namespace,
		)
		.map(({ checkpoint, stepRef, before }) => {
			const wrote = tasksAt(tasks, checkpoint);
			const after = checkpoint.values ?? {};
			const prior = before?.values ?? {};
			const changes = [
				...new Set([...Object.keys(prior), ...Object.keys(after)]),
			].flatMap((channel) => {
				const observed = observedChange(prior[channel], after[channel]);
				if (!observed) return [];
				return [
					{
						channel,
						change: observed.change,
						size: JSON.stringify(after[channel] ?? null).length,
						writer: writerOf(wrote, channel, checkpoint),
						keyedBy: observed.keyedBy,
						summary: "",
						appended: observed.appended,
						old: prior[channel],
						new: after[channel],
					},
				];
			});
			return {
				stepRef,
				checkpoint,
				nodes: wrote.map((task) => task.node),
				changes,
				tasks: wrote,
			};
		})
		.filter((step) => !filter.node || step.nodes.includes(filter.node));
}

function turnsOf(source: StateSource, thread: ThreadRef) {
	return source
		.runsOfThread(thread)
		.map((run, index) => ({ ...run, turn: index + 1 }));
}

/** A run's own turn: its place on its thread, 1 when alone (graph-bench-state#D18). */
export function turnOf(source: StateSource, run: RunRef): number {
	const thread = source.threadOf(run);
	if (!thread) return 1;
	const at = turnsOf(source, thread).find((each) => each.name === run.name);
	return at?.turn ?? 1;
}

function runChanges(
	source: StateSource,
	run: RunRef,
	turn: number,
	path: string,
): PathChange[] {
	const tasks = source.tasks(run);
	const channel = path.split(/[.[]/)[0] ?? path;
	return orderedCheckpoints(source, run)
		.filter(({ checkpoint }) => !checkpoint.namespace)
		.flatMap(({ checkpoint, stepRef, before }) => {
			const old = valueAt(before?.values ?? {}, path);
			const now = valueAt(checkpoint.values ?? {}, path);
			const observed = observedChange(old, now);
			if (!observed) return [];
			return [
				{
					run,
					turn,
					stepRef,
					step: checkpoint.step,
					writer: writerOf(tasksAt(tasks, checkpoint), channel, checkpoint),
					change: observed.change,
					old,
					new: now,
				},
			];
		});
}

/** Every step that changed `path`, over a run or every run of a thread; `sinceTurn` on a thread (graph-bench-state#D21). */
function changed(
	source: StateSource,
	at: RunRef | ThreadRef,
	path: string,
	sinceTurn?: number,
): PathHistory {
	const runs =
		"threadId" in at
			? turnsOf(source, at)
			: [{ ...at, turn: turnOf(source, at) }];
	const all = runs.flatMap((run) =>
		runChanges(
			source,
			{ graphId: run.graphId, name: run.name },
			run.turn,
			path,
		),
	);
	if (sinceTurn === undefined) return { path, changes: all, lastBefore: null };
	return {
		path,
		changes: all.filter((change) => change.turn >= sinceTurn),
		lastBefore: all.filter((change) => change.turn < sinceTurn).at(-1) ?? null,
	};
}

/** Every string in a value, with its path, list items by their key (graph-bench-state#D4). */
function* stringsOf(value: unknown, path: string): Generator<[string, string]> {
	if (typeof value === "string") yield [path, value];
	else if (Array.isArray(value)) {
		const key = itemKeyOf(value);
		for (const [index, item] of value.entries())
			yield* stringsOf(item, `${path}${itemStepText(item, index, key)}`);
	} else if (value && typeof value === "object")
		for (const [field, inner] of Object.entries(value))
			yield* stringsOf(inner, joinPath(path, field));
}

const EXCERPT_AROUND = 60;

/** The first step and path holding `text`. */
function find(source: StateSource, run: RunRef, text: string): FoundAt | null {
	const needle = text.toLowerCase();
	for (const { checkpoint, stepRef } of orderedCheckpoints(source, run))
		for (const [path, held] of stringsOf(checkpoint.values ?? {}, "")) {
			const at = held.toLowerCase().indexOf(needle);
			if (at < 0) continue;
			const from = Math.max(0, at - EXCERPT_AROUND);
			const excerpt = `${from ? "…" : ""}${held.slice(from, at + text.length + EXCERPT_AROUND)}${at + text.length + EXCERPT_AROUND < held.length ? "…" : ""}`;
			return {
				stepRef,
				step: checkpoint.step,
				path,
				excerpt: excerpt.replace(/\s+/g, " "),
			};
		}
	return null;
}

/** The mismatches of the last root checkpoint, or of every one; undefined when no state schema is known (D22). */
function check(
	source: StateSource,
	run: RunRef,
	allSteps = false,
): StepMismatch[] | undefined {
	const schema = source.schemas(run.graphId)?.state_schema;
	if (!schema || typeof schema !== "object") return undefined;
	const root = orderedCheckpoints(source, run).filter(
		({ checkpoint }) => !checkpoint.namespace,
	);
	const checked = allSteps ? root : root.slice(-1);
	return checked.flatMap(({ checkpoint, stepRef }) =>
		mismatchesOf(
			checkpoint.values ?? {},
			schema,
			schema as Record<string, unknown>,
		).map((mismatch) => ({
			...mismatch,
			stepRef,
			step: checkpoint.step,
		})),
	);
}

function propertiesOf(schema: unknown): Record<string, unknown> {
	return ((schema as { properties?: Record<string, unknown> } | undefined)
		?.properties ?? {}) as Record<string, unknown>;
}

/** The declared channels; undefined when the graph's schemas are not known. */
function schema(
	source: StateSource,
	graphId: string,
	channel?: string,
): ChannelSchema[] | undefined {
	const schemas = source.schemas(graphId);
	if (!schemas?.state_schema) return undefined;
	const root = schemas.state_schema as Record<string, unknown>;
	const inputs = propertiesOf(schemas.input_schema);
	const outputs = propertiesOf(schemas.output_schema);
	return Object.entries(propertiesOf(root))
		.filter(([name]) => channel === undefined || name === channel)
		.map(([name, declared]) => {
			const role =
				name in inputs && name in outputs
					? "input/output"
					: name in inputs
						? "input"
						: name in outputs
							? "output"
							: "internal";
			const description = (declared as { description?: unknown }).description;
			return {
				channel: name,
				type: declaredTypeOf(declared, root),
				role,
				description: typeof description === "string" ? description : null,
			};
		});
}

/** The runs of a thread, each its turn and the channels it changed. */
function thread(source: StateSource, at: ThreadRef): ThreadRuns {
	return {
		thread: at,
		runs: turnsOf(source, at).map((run) => {
			const root = source
				.checkpoints(run)
				.filter((checkpoint) => !checkpoint.namespace);
			const first = root[0]?.values ?? {};
			const last = root.at(-1)?.values ?? {};
			const channels = [
				...new Set([...Object.keys(first), ...Object.keys(last)]),
			];
			// a run's first checkpoint holds the thread's state before its input: what differs is what the turn changed
			return {
				...run,
				channelsChanged: channels.filter(
					(channel) => !sameValue(first[channel], last[channel]),
				),
			};
		}),
	};
}

export const StateReading = { steps, changed, find, check, schema, thread };
