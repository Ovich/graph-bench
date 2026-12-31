// A run taken as a case: the input a replay starts on. Of a step, what the step was given in that run, the last time it
// called a model there; of a whole graph, what the graph was given, with its store as it stood. A run that can't be replayed
// says why.
import { redactedIn, type WorkOn } from "@graph-bench/contracts";
import { CallReading } from "../calls/reading";
import {
	type CaseSeed,
	type EntryRecord,
	isHookRun,
	type Records,
	type RunRow,
	runIdsOf,
	seedTemplated,
} from "../records";
import { Versions } from "../versions";
import { type CaseDraft, casesOfRun } from "./reading/case-extraction";

export type RunAsCase =
	/** `times`: how many times the step called a model in the run, where that is more than once. */
	{ made: CaseDraft; times?: number } | { why: string };

/** How a run ended that gives no case. */
const NOT_ENDED_WELL: Partial<Record<RunRow["status"], string>> = {
	pending: "it has not begun yet: name it once it ended",
	running: "it is still running: name it once it ended",
	error: "it failed",
	timeout: "it ran out of time",
	cut: "it was cut while it ran",
	unknown: "nobody knows how it ended",
};

export function runAsCase(
	records: Records,
	folder: string,
	{ graph, step }: WorkOn,
	run: RunRow,
): RunAsCase {
	const why = NOT_ENDED_WELL[run.status];
	if (why) return { why };
	const read = step
		? stepOfRun(records, folder, step, run)
		: graphOfRun(records, graph, run);
	if ("why" in read) return read;
	const { input, parent, threadBefore } = read.made;
	const [first, ...more] = redactedIn({ input, parent, threadBefore });
	return first
		? {
				why: `the app's capture took a secret out of ${first}${more.length ? ` and ${more.length} more` : ""}: not replayed without it`,
			}
		: read;
}

function stepOfRun(
	records: Records,
	folder: string,
	step: string,
	run: RunRow,
): RunAsCase {
	const calls = CallReading.read(records, run).map(({ record }) => record);
	const entry = records.entries.ofRun(run.runId);
	const { cases, refused } = casesOfRun(
		{
			// an app's run has its configurable in its entry
			run: isHookRun(run) ? { ...run, config: entry?.configurable } : run,
			checkpoints: records.state.checkpointsOf(run),
			tasks: records.state.tasksOf(run),
			calls,
		},
		{ node: step, requires: Versions.replayRequires(folder, run.graphId) },
	);
	const calling = cases.filter((each) => each.calls);
	const made = calling.at(-1);
	if (made)
		return {
			made,
			...(calling.length > 1 ? { times: calling.length } : {}),
		};
	const [first] = refused;
	if (first) return { why: first.why };
	if (!cases.length) return { why: `${step} did not run in it` };
	const isWatched =
		run.byBench ||
		calls.some(({ source }) => source !== "state") ||
		entry !== undefined;
	return {
		why: isWatched ? `${step} called no model in it` : CALLS_UNKEPT,
	};
}

/** Why a run recorded with capture off is no case: what its step sent is what a replay needs. */
export const CALLS_UNKEPT =
	"its model calls were not kept, as capture was off: turn it on, then run it again";

function graphOfRun(records: Records, graph: string, run: RunRow): RunAsCase {
	const entry = records.entries.ofGraphRun(graph, run.runId);
	if (!entry)
		return {
			why: "it was recorded without the capture hook, so its store was not kept: run it again with it, gbench record -- <your app's start command>",
		};
	const threadBefore = threadBeforeOf(records, run);
	const { thread, tags } = records.entries.rootThreadOf(entry.entry);
	const group = tagValueOf(tags, "group");
	return {
		made: {
			graph,
			node: graph,
			namespace: "",
			sourceRun: run.name,
			thread,
			taskId: entry.entry,
			step: 0,
			input: entry.input,
			asNode: "__start__",
			configurable: entry.configurable,
			startedAt: entry.startedAt,
			calls: CallReading.read(records, run).filter(
				({ record }) => record.kind === "model",
			).length,
			seed: seedOf(records, entry),
			...(threadBefore ? { threadBefore } : {}),
			...(group ? { group } : {}),
			...(entry.recursionLimit ? { recursionLimit: entry.recursionLimit } : {}),
		},
	};
}

/** The newest runs of a graph the one before is looked for in. */
const RUNS_READ = 5_000;

/** The thread as the runs before this one left it: what its first state holds, the run's own input not in it yet. */
function threadBeforeOf(
	records: Records,
	run: RunRow,
): CaseDraft["threadBefore"] {
	const first = records.state
		.checkpointsOf(run)
		// a JS server's stream names no state before it: the thread's history, read after, does
		.find(
			({ namespace, source, parentId }) =>
				!namespace && source === "input" && parentId,
		);
	if (first?.values === undefined) return undefined;
	for (const before of records.runs.heads({
		graphId: run.graphId,
		limit: RUNS_READ,
	})) {
		if (before.threadId !== run.threadId || before.name === run.name) continue;
		const left = records.state
			.checkpointsOf(before)
			.find(({ checkpointId }) => checkpointId === first.parentId);
		if (!left) continue;
		const writer = records.state
			.tasksOf(before)
			.findLast(({ namespace, step }) => !namespace && step === left.step);
		return {
			values: first.values,
			...(writer ? { asNode: writer.node } : {}),
		};
	}
	return { values: first.values };
}

/** The value a case's tags give a key, `""` for none. */
const tagValueOf = (tags: readonly string[], key: string): string =>
	tags.find((tag) => tag.startsWith(`${key}:`))?.slice(key.length + 1) ?? "";

/** The store as the invocation started on it, and what that covers: each namespace whole, each searched prefix's subtree,
 * each get that found nothing; a namespace keyed by its thread or run id by its placeholder (T82). */
function seedOf(records: Records, entry: EntryRecord): CaseSeed {
	const { namespaces, subtrees, items } = records.entries.seedOf(entry);
	// every get of the root call's tree that found a key the tree had not written: a nested graph's too (T111)
	const written = new Set<string>();
	const absent = records.entries
		.ofRoot(entry.root)
		.flatMap(({ entry: each }) => records.entries.storeOps(each))
		.sort((one, other) => one.seq - other.seq)
		.flatMap((op) => {
			if (op.op === "search") return [];
			const address = JSON.stringify([op.namespace, op.key]);
			if (op.op !== "get") written.add(address);
			return op.op === "get" && op.result === null && !written.has(address)
				? [{ namespace: op.namespace, key: op.key }]
				: [];
		});
	return seedTemplated(
		{
			namespaces,
			...(subtrees.length ? { subtrees } : {}),
			...(absent.length ? { absent } : {}),
			items,
		},
		runIdsOf(entry),
	);
}
