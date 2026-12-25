// The six readings of a state (graph-bench-state §3): steps, a path's history, a text's first place, the check,
// the declared channels, a thread's runs. They read only the records, through `StateSource`.
import type {
	ChangeBaseline,
	ChangeTier,
	ChannelChange,
	ChannelSchemaItem,
	ChannelWrite,
	DiffShape,
	ItemChange,
	RankedChange,
	RankedSubgraphChange,
	RunChannelChange,
	Seeding,
	SnapshotRow,
	StateSnapshot,
	SubgraphChannelChange,
} from "@graph-bench/contracts";
import {
	declaredDescriptionOf,
	declaredTypeOf,
	type Mismatch,
	mismatchesOf,
} from "./state-check";
import {
	changeSizeOf,
	countedChange,
	diffShapeOf,
	itemChanges,
	observedChange,
} from "./state-diff";
import {
	addedItemsOf,
	allHeldBy,
	SubgraphWrittenItems,
} from "./state-handback";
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
	/** the run's own step this one ran in */
	rootStep: number;
	checkpoint: CheckpointState;
	nodes: string[];
	/** each change with the channel's value before the step and after it */
	changes: (ChannelChange & {
		appended: unknown[];
		old: unknown;
		new: unknown;
		baseline: ChangeBaseline | null;
	})[];
	tasks: TaskState[];
}

interface PathChange {
	run: RunRef;
	turn: number;
	stepRef: string;
	step: number;
	writer: string | null;
	change: ChannelChange["change"];
	old: unknown;
	new: unknown;
	baseline: ChangeBaseline | null;
	/** the thread's input step: the root checkpoint the run's input wrote (D3: only it seeds a thread) */
	inputStep: boolean;
	/** a subgraph's input checkpoint that only copies its parent's value of the channel */
	copiesParent: boolean;
	/** the subgraph node whose return handed this write's items back to the parent, items already listed in its namespace */
	handedBackFrom: string | null;
	/** a list's or object's changes item by item; undefined for a scalar (graph-bench-field-fixes-2#D2) */
	items: ItemChange[] | undefined;
}

interface PathHistory {
	path: string;
	changes: PathChange[];
	/** runs read, in order; with `since`, the last change before it is the last writer */
	lastBefore: PathChange | null;
}

interface FoundAt {
	stepRef: string;
	step: number;
	path: string;
	excerpt: string;
}

interface StepMismatch extends Mismatch {
	stepRef: string;
	step: number;
}

type ChannelSchema = Omit<ChannelSchemaItem, "address">;

interface ThreadRuns {
	thread: ThreadRef;
	runs: (RunOnThread & {
		turn: number;
		channelsChanged: string[];
		changes: RunChannelChange[];
	})[];
}

/** The namespace a subgraph's namespace was started from: `a:1|b:2` was started by `a:1`, `a:1` by the root (""). */
const parentNamespaceOf = (namespace: string) =>
	namespace.includes("|") ? namespace.slice(0, namespace.lastIndexOf("|")) : "";

/** A subgraph's namespace `<node>:<task id>|…` as its node names. */
function namespaceNodes(namespace: string): string[] {
	return namespace
		? namespace.split("|").map((part) => part.split(":")[0] ?? part)
		: [];
}

/** A task id's prefix that tells parallel instances of one subgraph apart (graph-bench-state#D18, V1-3). */
const INSTANCE_ID_CHARS = 8;

/**
 * Parallel instances of one subgraph (a `Send` fan-out) share their node path: each gets `#<task id prefix>`, or its
 * index when the namespace carries no task id. A subgraph run once gets none.
 */
function subgraphInstances(
	checkpoints: CheckpointState[],
): Map<string, string> {
	const byNodes = new Map<string, string[]>();
	for (const { namespace } of checkpoints) {
		if (!namespace) continue;
		const nodes = namespaceNodes(namespace).join("/");
		const seen = byNodes.get(nodes) ?? [];
		if (!seen.includes(namespace)) byNodes.set(nodes, [...seen, namespace]);
	}
	const instances = new Map<string, string>();
	for (const namespaces of byNodes.values())
		if (namespaces.length > 1)
			for (const [index, namespace] of namespaces.entries()) {
				const taskId = namespace.split("|").at(-1)?.split(":")[1];
				instances.set(
					namespace,
					taskId ? taskId.slice(0, INSTANCE_ID_CHARS) : String(index + 1),
				);
			}
	return instances;
}

/**
 * A run's checkpoints, each once and in step order (field-017#D15). A checkpoint the history repeats (same id and
 * namespace) counts once; so does a root checkpoint the history gives again under another id, a run's root steps being
 * its own. The records hold them as received, the stream's then the history's: the root checkpoints are put in step
 * order, each with the subgraph checkpoints that followed it.
 */
function checkpointsOnce(source: StateSource, run: RunRef): CheckpointState[] {
	const read = source.checkpoints(run);
	const once = readInOrder.get(read) ?? inOrder(read);
	readInOrder.set(read, once);
	return once;
}

const readInOrder = new WeakMap<CheckpointState[], CheckpointState[]>();

function inOrder(checkpoints: CheckpointState[]): CheckpointState[] {
	const seen = new Set<string>();
	const rootSteps = new Set<number>();
	const groups: CheckpointState[][] = [];
	for (const checkpoint of checkpoints) {
		const key = `${checkpoint.namespace}|${checkpoint.checkpointId}`;
		if (seen.has(key)) continue;
		seen.add(key);
		if (!checkpoint.namespace) {
			if (rootSteps.has(checkpoint.step)) continue;
			rootSteps.add(checkpoint.step);
			groups.push([checkpoint]);
		} else if (groups.length === 0) groups.push([checkpoint]);
		else groups.at(-1)?.push(checkpoint);
	}
	const stepOf = (group: CheckpointState[]) =>
		group[0]?.namespace ? Number.NEGATIVE_INFINITY : (group[0]?.step ?? 0);
	return groups
		.map((group, index) => ({ group, index }))
		.sort((a, b) => stepOf(a.group) - stepOf(b.group) || a.index - b.index)
		.flatMap(({ group }) => group);
}

/** A run's tasks, each once (same namespace and task id). */
function tasksOnce(source: StateSource, run: RunRef): TaskState[] {
	const seen = new Set<string>();
	return source
		.tasks(run)
		.filter(
			(task) =>
				!seen.has(`${task.namespace}|${task.taskId}`) &&
				seen.add(`${task.namespace}|${task.taskId}`),
		);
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
		? checkpointsOnce(source, before)
				.filter((checkpoint) => !checkpoint.namespace)
				.at(-1)
		: undefined;
}

/**
 * The root step a subgraph's checkpoint ran in, once the records hold it: its task's, by the id in the first segment
 * of its namespace; without one, the next root step its node ran in.
 */
function holdingSteps(
	source: StateSource,
	run: RunRef,
	checkpoints: CheckpointState[],
) {
	const tasks = tasksOnce(source, run).filter((task) => !task.namespace);
	const roots = checkpoints.flatMap((checkpoint, at) =>
		checkpoint.namespace ? [] : [{ step: checkpoint.step, at }],
	);
	return (namespace: string, at: number): number | undefined => {
		const [node = "", id] = (namespace.split("|")[0] ?? "").split(":");
		const own = id && tasks.find((task) => task.taskId === id)?.step;
		if (typeof own === "number")
			return roots.find((root) => root.step === own)?.step;
		return roots.find(
			(root) =>
				root.at > at &&
				tasks.some((task) => task.node === node && task.step === root.step),
		)?.step;
	};
}

/**
 * Every checkpoint of a run with its step address and the checkpoint it follows, the turn before's included. A
 * subgraph re-seeded from its parent each run follows, at its first checkpoint, the parent's state at the end of the
 * turn before (graph-bench-field-fixes#D4, #D11): `baseline` names that turn; null when diffed against absent.
 */
function orderedCheckpoints(source: StateSource, run: RunRef) {
	const checkpoints = checkpointsOnce(source, run);
	let lastSeen = -1;
	const byId = new Map(
		checkpoints.map((checkpoint) => [checkpoint.checkpointId, checkpoint]),
	);
	const lastOfNamespace = new Map<string, CheckpointState>();
	const previous = previousTurnEnd(source, run);
	if (previous) lastOfNamespace.set("", previous);
	const previousTurn: ChangeBaseline | null = previous
		? { turn: turnOf(source, run) - 1 }
		: null;
	const instanceOf = subgraphInstances(checkpoints);
	const holderOf = holdingSteps(source, run, checkpoints);
	return checkpoints.map((checkpoint, at) => {
		if (!checkpoint.namespace) lastSeen = checkpoint.step;
		const rootStep = checkpoint.namespace
			? (holderOf(checkpoint.namespace, at) ?? lastSeen)
			: checkpoint.step;
		const nested = namespaceNodes(checkpoint.namespace).map(
			(node) => `/ns:${node}`,
		);
		const instance = instanceOf.get(checkpoint.namespace);
		const stepRef = checkpoint.namespace
			? `state@${rootStep}${nested.join("")}@${subgraphStepText(checkpoint)}${instance ? `#${instance}` : ""}`
			: `state@${checkpoint.step}`;
		const followed =
			(checkpoint.parentId ? byId.get(checkpoint.parentId) : undefined) ??
			lastOfNamespace.get(checkpoint.namespace);
		lastOfNamespace.set(checkpoint.namespace, checkpoint);
		if (followed || !checkpoint.namespace)
			return {
				checkpoint,
				stepRef,
				rootStep,
				before: followed,
				baseline: null,
			};
		return {
			checkpoint,
			stepRef,
			rootStep,
			before: previous && seededPart(previous, checkpoint),
			baseline: previousTurn,
		};
	});
}

/**
 * The parent's state at the turn before, cut to the channels the subgraph holds: a parent channel the subgraph's
 * state has not is none of its changes (the field project: `ns:gatherer@input:requirements` was "value replaced" by absent).
 */
function seededPart(
	previous: CheckpointState,
	checkpoint: CheckpointState,
): CheckpointState {
	const held = checkpoint.values ?? {};
	const values = Object.fromEntries(
		Object.entries(previous.values ?? {}).filter(
			([channel]) => channel in held,
		),
	);
	return { ...previous, values };
}

/**
 * A subgraph's input checkpoint is addressed `@input` (graph-bench-field-fixes-2#D3, #D10): LangGraph's step −1 on
 * the first run, a later step on a thread's next turns; its source says which it is.
 */
const subgraphStepText = (checkpoint: CheckpointState) =>
	checkpoint.source === "input" ? "input" : String(checkpoint.step);

/** A typed step address with `@-1` in a namespace read as `@input` (graph-bench-field-fixes-2#D10). */
export function canonicalStepRef(stepRef: string): string {
	return stepRef.replace(/(\/ns:[^@/:]+@)-1(?=#|\/|$)/g, "$1input");
}

/** The run's input, the writer of an input checkpoint. */
const INPUT_WRITER = "input";

/** The task whose result wrote a channel at a checkpoint (graph-bench-state#D2); null when none says so. */
function writerOf(
	tasks: TaskState[],
	channel: string,
	checkpoint: CheckpointState,
	before: CheckpointState | null | undefined,
): string | null {
	if (checkpoint.source === "input") return INPUT_WRITER;
	const wrote = tasks.find((task) => task.result && channel in task.result);
	if (wrote) return wrote.node;
	// the graph's entry puts the input in the state; an app's steps have no task of it
	if (!tasks.length && !checkpoint.namespace && before?.source === "input")
		return "__start__";
	return tasks.length === 1 ? (tasks[0]?.node ?? null) : null;
}

function tasksAt(tasks: TaskState[], checkpoint: CheckpointState): TaskState[] {
	return tasks.filter(
		(task) =>
			task.namespace === checkpoint.namespace && task.step === checkpoint.step,
	);
}

/** A run's steps by source, which lives for one answer: its changes, its ranking and its end each read them. */
const stepsRead = new WeakMap<StateSource, Map<string, StateStep[]>>();

function steps(
	source: StateSource,
	run: RunRef,
	filter: StepFilter = {},
): StateStep[] {
	const read = stepsRead.get(source) ?? new Map<string, StateStep[]>();
	stepsRead.set(source, read);
	const all = read.get(runAddressOf(run)) ?? allSteps(source, run);
	read.set(runAddressOf(run), all);
	return all.filter(
		({ checkpoint, nodes }) =>
			(filter.namespace === undefined ||
				checkpoint.namespace === filter.namespace) &&
			(!filter.node || nodes.includes(filter.node)),
	);
}

/** A change of which only the channel and its writer are told. */
const MARK = {
	...{ change: "set" as const, size: 0, keyedBy: null, summary: "" },
	...{ appended: [], old: undefined, new: undefined, baseline: null },
};

function allSteps(source: StateSource, run: RunRef): StateStep[] {
	const tasks = tasksOnce(source, run);
	return orderedCheckpoints(source, run).map(
		({ checkpoint, stepRef, rootStep, before, baseline }) => {
			const wrote = tasksAt(tasks, checkpoint);
			const after = checkpoint.values ?? {};
			const prior = before?.values ?? {};
			const changes = [
				...new Set([...Object.keys(prior), ...Object.keys(after)]),
			].flatMap((channel) => {
				const isSame = source.isSameChannel?.(prior, after, channel);
				if (isSame) return [];
				if (isSame === false && source.marksOnly && !checkpoint.namespace)
					return [
						{
							...MARK,
							channel,
							writer: writerOf(wrote, channel, checkpoint, before),
						},
					];
				const observed = observedChange(prior[channel], after[channel]);
				if (!observed) return [];
				return [
					{
						channel,
						change: observed.change,
						size: JSON.stringify(after[channel] ?? null).length,
						writer: writerOf(wrote, channel, checkpoint, before),
						keyedBy: observed.keyedBy,
						summary: "",
						appended: observed.appended,
						old: prior[channel],
						new: after[channel],
						baseline,
					},
				];
			});
			return {
				stepRef,
				rootStep,
				checkpoint,
				nodes: wrote.map((task) => task.node),
				changes,
				tasks: wrote,
			};
		},
	);
}

/** The channels a run's root steps changed, each once in the order first changed: `steps`' own, without their values. */
function channelNamesChangedBy(source: StateSource, run: RunRef): string[] {
	const names = new Set<string>();
	for (const { checkpoint, before } of orderedCheckpoints(source, run)) {
		if (checkpoint.namespace) continue;
		const prior = before?.values ?? {};
		const after = checkpoint.values ?? {};
		for (const channel of [...Object.keys(prior), ...Object.keys(after)])
			if (!names.has(channel) && observedChange(prior[channel], after[channel]))
				names.add(channel);
	}
	return [...names];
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
	const tasks = tasksOnce(source, run);
	const channel = path.split(/[.[]/)[0] ?? path;
	// a subgraph's steps too: its inner nodes are the writers (V1-1)
	const ordered = orderedCheckpoints(source, run);
	// every value each namespace held in this turn, so a seed is compared with its own parent's, however the checkpoints
	// are ordered: the root's, or the subgraph's that started it (field-017#D14); the root held the turn before's end first
	const heldByNamespace = new Map<string, Array<Record<string, unknown>>>([
		["", [previousTurnEnd(source, run)?.values ?? {}]],
	]);
	for (const { checkpoint } of ordered)
		heldByNamespace.set(checkpoint.namespace, [
			...(heldByNamespace.get(checkpoint.namespace) ?? []),
			checkpoint.values ?? {},
		]);
	const subgraphWritten = new SubgraphWrittenItems();
	return ordered.flatMap(({ checkpoint, stepRef, before, baseline }) => {
		const parentHeld =
			heldByNamespace.get(parentNamespaceOf(checkpoint.namespace)) ?? [];
		const old = valueAt(before?.values ?? {}, path);
		const now = valueAt(checkpoint.values ?? {}, path);
		const observed = observedChange(old, now);
		if (!observed) return [];
		const added = addedItemsOf(old, now);
		// a subgraph's start copying what its parent holds: the same value, or the same items appended (field-017#D15)
		const copiesParent =
			Boolean(checkpoint.namespace) &&
			checkpoint.source === INPUT_WRITER &&
			(parentHeld.some((values) =>
				sameValue(now ?? null, valueAt(values, path) ?? null),
			) ||
				allHeldBy(
					added,
					parentHeld.map((values) => valueAt(values, path)),
				));
		const subgraphNode = namespaceNodes(checkpoint.namespace)[0];
		if (subgraphNode && !copiesParent) subgraphWritten.add(added, subgraphNode);
		const handedBackFrom =
			checkpoint.namespace || checkpoint.source === INPUT_WRITER
				? null
				: subgraphWritten.handedBackFrom(added);
		return [
			{
				run,
				turn,
				stepRef,
				step: checkpoint.step,
				writer: writerOf(
					tasksAt(tasks, checkpoint),
					channel,
					checkpoint,
					before,
				),
				change: observed.change,
				old,
				new: now,
				baseline,
				inputStep: !checkpoint.namespace && checkpoint.source === INPUT_WRITER,
				copiesParent,
				handedBackFrom,
				items: itemChanges(old, now),
			},
		];
	});
}

/** Whether a step's tasks wrote no channel (a router): their results hold none (graph-bench-field-fixes#D12). */
export function wroteNothing(step: StateStep): boolean {
	if (step.checkpoint.source === INPUT_WRITER) return false;
	// a step with no task recorded wrote nothing only when nothing changed at it
	return step.tasks.length
		? !step.tasks.some((task) => Object.keys(task.result ?? {}).length > 0)
		: !step.changes.length;
}

/**
 * Each channel a run changed, from the state before it (the turn before's end) to its last root checkpoint, counted
 * by its observed diff, with every node that wrote it, a subgraph's included (graph-bench-field-fixes#D2, #D12).
 */
function channelsChangedBy(
	source: StateSource,
	run: RunRef,
): RunChannelChange[] {
	return runChangesWithValues(source, run).map(
		({ before: _before, after: _after, ...change }) => change,
	);
}

/** The value a change went from and to, kept beside it for its shape (graph-bench-large-state#D2). */
type WithValues<Change> = Change & { before: unknown; after: unknown };

/** The state before a run, the turn before's end, and the one it left. */
const endsOf = (source: StateSource, run: RunRef) => ({
	prior: previousTurnEnd(source, run)?.values ?? {},
	after:
		checkpointsOnce(source, run)
			.filter((checkpoint) => !checkpoint.namespace)
			.at(-1)?.values ?? {},
});

function runChangesWithValues(
	source: StateSource,
	run: RunRef,
): WithValues<RunChannelChange>[] {
	const { prior, after } = endsOf(source, run);
	const writers = new Map<string, Set<string>>();
	for (const step of steps(source, run))
		for (const change of step.changes)
			if (change.writer && change.writer !== INPUT_WRITER)
				writers.set(
					change.channel,
					(writers.get(change.channel) ?? new Set()).add(change.writer),
				);
	return [...new Set([...Object.keys(prior), ...Object.keys(after)])].flatMap(
		(channel) => {
			if (source.isSameChannel?.(prior, after, channel)) return [];
			const summary = countedChange(prior[channel], after[channel]);
			return summary
				? [
						{
							channel,
							summary,
							writers: [...(writers.get(channel) ?? [])],
							before: prior[channel],
							after: after[channel],
						},
					]
				: [];
		},
	);
}

/**
 * Each channel a subgraph changed in a run, from its input checkpoint to its last, with the nodes that wrote it and
 * whether its parent took it up after it ran (graph-bench-field-fixes-2#D4, #D9).
 */
function subgraphChannelsChangedBy(
	source: StateSource,
	run: RunRef,
): SubgraphChannelChange[] {
	return subgraphChangesWithValues(source, run).map(
		({ before: _before, after: _after, ...change }) => change,
	);
}

function subgraphChangesWithValues(
	source: StateSource,
	run: RunRef,
): WithValues<SubgraphChannelChange>[] {
	const ordered = orderedCheckpoints(source, run).map(
		({ checkpoint }) => checkpoint,
	);
	const tasks = tasksOnce(source, run);
	const instanceOf = subgraphInstances(ordered);
	const namespaces = [
		...new Set(ordered.map((checkpoint) => checkpoint.namespace)),
	].filter(Boolean);
	return namespaces.flatMap((namespace) => {
		const own = ordered.filter((each) => each.namespace === namespace);
		// what the subgraph received: its first step past the input checkpoint, the parent's values applied
		const first =
			(own.find((each) => each.source !== "input") ?? own[0])?.values ?? {};
		const last = own.at(-1)?.values ?? {};
		const parentNamespace = namespace.split("|").slice(0, -1).join("|");
		const startsAt = ordered.findIndex((each) => each.namespace === namespace);
		const parentBefore = ordered
			.slice(0, startsAt)
			.filter((each) => each.namespace === parentNamespace)
			.at(-1);
		const parentAfter = ordered
			.filter((each) => each.namespace === parentNamespace)
			.at(-1);
		const instance = instanceOf.get(namespace);
		const subgraph = `${namespaceNodes(namespace).join(" › ")}${instance ? `#${instance}` : ""}`;
		return [...new Set([...Object.keys(first), ...Object.keys(last)])].flatMap(
			(channel): WithValues<SubgraphChannelChange>[] => {
				const summary = countedChange(first[channel], last[channel]);
				if (!summary) return [];
				const runsOf = new Map<string, number>();
				for (const task of tasks)
					if (
						task.namespace === namespace &&
						task.result &&
						channel in task.result
					)
						runsOf.set(task.node, (runsOf.get(task.node) ?? 0) + 1);
				const parentSummary = countedChange(
					parentBefore?.values?.[channel],
					parentAfter?.values?.[channel],
				);
				const parentWriters = [
					...new Set(
						tasks
							.filter(
								(task) =>
									task.namespace === parentNamespace &&
									task.step >
										(parentBefore?.step ?? Number.NEGATIVE_INFINITY) &&
									task.result &&
									channel in task.result,
							)
							.map((task) => task.node),
					),
				];
				return [
					{
						subgraph,
						namespace,
						channel,
						summary,
						writers: [...runsOf].map(([node, runs]) => ({ node, runs })),
						parent: parentSummary
							? { summary: parentSummary, writers: parentWriters }
							: null,
						before: first[channel],
						after: last[channel],
					},
				];
			},
		);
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
	const ordered = orderedCheckpoints(source, run);
	// --all-steps covers the subgraphs' steps too, their channels by the graph's declared types; a subgraph's state
	// is not the whole state, so nothing is required of it (V1-16)
	const checked = allSteps
		? ordered
		: ordered.filter(({ checkpoint }) => !checkpoint.namespace).slice(-1);
	return checked.flatMap(({ checkpoint, stepRef }) =>
		mismatchesOf(
			checkpoint.values ?? {},
			schema,
			schema as Record<string, unknown>,
		)
			.filter(
				(mismatch) => !checkpoint.namespace || mismatch.rule !== "required",
			)
			.map((mismatch) => ({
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
			return {
				channel: name,
				type: declaredTypeOf(declared, root),
				role,
				description: declaredDescriptionOf(declared, root),
			};
		});
}

/** The runs of a thread, each its turn and the channels it changed. */
function thread(source: StateSource, at: ThreadRef): ThreadRuns {
	return {
		thread: at,
		runs: turnsOf(source, at).map((run) => {
			const root = checkpointsOnce(source, run).filter(
				(checkpoint) => !checkpoint.namespace,
			);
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
				changes: channelsChangedBy(source, run),
			};
		}),
	};
}

const TIER_ORDER: Record<ChangeTier, number> = { read: 0, input: 1, other: 2 };

/**
 * The channels a run's model-calling tasks read (graph-bench-large-state#D1): the input of each task whose node and
 * step match a model call of the run.
 */
function modelReadChannels(source: StateSource, run: RunRef): Set<string> {
	const calledAt = new Set(
		source.modelCallSteps(run).map(({ node, step }) => `${node}@${step}`),
	);
	const read = new Set<string>();
	for (const task of tasksOnce(source, run))
		if (
			calledAt.has(`${task.node}@${task.step}`) &&
			task.input &&
			typeof task.input === "object" &&
			!Array.isArray(task.input)
		)
			for (const channel of Object.keys(task.input)) read.add(channel);
	return read;
}

/** A change's tier, size and shape, ranked by tier then by size, larger first (graph-bench-large-state#D1, #D2). */
function rankedOf<Change extends { channel: string }>(
	changes: WithValues<Change>[],
	tierOf: (channel: string) => ChangeTier,
): (Change & { tier: ChangeTier; size: number; shape: DiffShape })[] {
	return changes
		.map(({ before, after, ...change }) => {
			const shape = diffShapeOf(before, after);
			return {
				...(change as unknown as Change),
				tier: tierOf(change.channel),
				size: changeSizeOf(shape),
				shape,
			};
		})
		.sort(
			(left, right) =>
				TIER_ORDER[left.tier] - TIER_ORDER[right.tier] ||
				right.size - left.size,
		);
}

interface RankedRun {
	changes: RankedChange[];
	/** each subgraph's changes ranked, the subgraphs in the order they ran */
	subgraphs: RankedSubgraphChange[];
	seeding: Seeding | null;
}

/** A run's changes ranked and shaped; a thread's first run is seeding (graph-bench-large-state#D1–#D3). */
function ranked(source: StateSource, run: RunRef): RankedRun {
	const declared = source.schemas(run.graphId);
	const outputs = propertiesOf(declared?.output_schema);
	const inputs = propertiesOf(declared?.input_schema);
	const read = modelReadChannels(source, run);
	const tierOf = (channel: string): ChangeTier =>
		channel in outputs || read.has(channel)
			? "read"
			: channel in inputs
				? "input"
				: "other";
	const subgraphs = subgraphChangesWithValues(source, run);
	const order = [...new Set(subgraphs.map((change) => change.namespace))];
	const seeding = turnOf(source, run) === 1;
	const lastRoot = checkpointsOnce(source, run)
		.filter((checkpoint) => !checkpoint.namespace)
		.at(-1);
	return {
		changes: rankedOf(runChangesWithValues(source, run), tierOf),
		subgraphs: order.flatMap((namespace) =>
			rankedOf(
				subgraphs.filter((change) => change.namespace === namespace),
				tierOf,
			),
		),
		seeding: seeding
			? { channels: Object.keys(lastRoot?.values ?? {}).length }
			: null,
	};
}

/** Every channel a run or a thread's checkpoints hold, declared ones included: what `--changed` and `--channel` may name. */
function channelsOf(source: StateSource, at: RunRef | ThreadRef): string[] {
	const runs = "threadId" in at ? source.runsOfThread(at) : [at];
	const held = runs.flatMap((run) =>
		checkpointsOnce(source, run).flatMap((checkpoint) =>
			Object.keys(checkpoint.values ?? {}),
		),
	);
	const declared = (schema(source, at.graphId) ?? []).map(
		(each) => each.channel,
	);
	return [...new Set([...held, ...declared])];
}

const runAddressOf = (run: RunRef) => `${run.graphId}/${run.name}`;

/** The subgraph node a step address is inside (`state@2/ns:gatherer@input` is `gatherer`); null at the root. */
const subgraphNodeAt = (stepRef: string) =>
	[...stepRef.matchAll(/\/ns:([^@/:#]+)/g)].at(-1)?.[1] ?? null;

/** Every write of a channel over a thread's runs, subgraphs' included: the channel's log (graph-bench-large-state US3). */
function channelLog(
	source: StateSource,
	thread: ThreadRef,
	channel: string,
): ChannelWrite[] {
	const written = new Set<string>();
	return changed(source, thread, channel)
		.changes.filter((write) => !write.copiesParent && !write.handedBackFrom)
		.filter((write) => {
			// the log never lists one write twice (field-017#D15): same run, address, writer and change
			const key = [
				write.run.name,
				write.stepRef,
				write.writer,
				write.change,
			].join("|");
			return !written.has(key) && written.add(key);
		})
		.map((write) => ({
			address: `${runAddressOf(write.run)}/${write.stepRef}`,
			run: write.run.name,
			turn: write.turn,
			step: write.step,
			writer: write.writer ?? subgraphNodeAt(write.stepRef),
			seed: write.inputStep,
			change: write.change,
			summary: countedChange(write.old, write.new) ?? write.change,
			shape: diffShapeOf(write.old, write.new),
			value: write.new,
		}));
}

/**
 * One checkpoint's channels (graph-bench-large-state US4): role and declared type, value, the last write at or
 * before it in its run; the run's last root checkpoint when none is named. Undefined for a checkpoint not recorded.
 */
function snapshot(
	source: StateSource,
	run: RunRef,
	checkpointId?: string,
): StateSnapshot | undefined {
	const all = steps(source, run);
	const at = checkpointId
		? all.findIndex((step) => step.checkpoint.checkpointId === checkpointId)
		: all.findLastIndex((step) => !step.checkpoint.namespace);
	const shown = all[at];
	if (!shown) return undefined;
	const declared = new Map(
		(schema(source, run.graphId) ?? []).map((each) => [each.channel, each]),
	);
	const lastWrite = new Map<string, { writer: string | null; step: number }>();
	for (const step of all.slice(0, at + 1))
		if (step.checkpoint.namespace === shown.checkpoint.namespace)
			for (const change of step.changes)
				lastWrite.set(change.channel, {
					writer: change.writer,
					step: step.checkpoint.step,
				});
	const changedHere = new Set(shown.changes.map((change) => change.channel));
	const address = `${runAddressOf(run)}/${shown.stepRef}`;
	return {
		address,
		checkpointId: shown.checkpoint.checkpointId,
		namespace: shown.checkpoint.namespace,
		step: shown.checkpoint.step,
		rows: Object.entries(shown.checkpoint.values ?? {}).map(
			([channel, value]): SnapshotRow => ({
				channel,
				address: `${address}:${channel}`,
				role: declared.get(channel)?.role ?? null,
				type: declared.get(channel)?.type ?? null,
				value,
				writer: lastWrite.get(channel)?.writer ?? null,
				step: lastWrite.get(channel)?.step ?? null,
				changed: changedHere.has(channel),
			}),
		),
	};
}

export const StateReading = {
	ranked,
	channelsOf,
	channelLog,
	snapshot,
	steps,
	endsOf,
	channelsChangedBy,
	channelNamesChangedBy,
	subgraphChannelsChangedBy,
	changed,
	find,
	check,
	schema,
	thread,
};
