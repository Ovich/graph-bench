// One sample (node-replay#D5, #D6): a thread on the version's server, the case's state written as the node before it (a
// nested case: the parent's first, then the subgraph's under its pending task), run with no input up to the node, or a
// node routed by `Command` reached by a goto (NEW-12, replay-start.ts), or `--through` a later one, with the recorded
// configurable and `gbench: {replay, at}`.
import {
	RunStream,
	ServerRefused,
	type StreamPart,
	Threads,
} from "@graph-bench/langgraph";
import { Calls } from "../calls";
import type {
	CapturedCallRecord,
	CaseRecord,
	Records,
	SampleRecord,
} from "../records";
import { CAPTURE_SETTLE_MS, REPLAY_RUN_LIMIT_S } from "./consts";
import { outsideCauseOf } from "./failure-cause";
import type { ReplayTarget } from "./replay-check";
import {
	ReplayCrashed,
	ReplayFailed,
	ReplayRefused,
	ReplayTooLong,
} from "./replay-refused";
import { type ReplayStart, replayStartOf } from "./replay-start";
import { type PriceOfCall, SampleFold } from "./sample-fold";
import { withSent } from "./sample-sent";

/** The capture hook's calls of one Agent Server run, read now; none when the version's server captures nothing. */
export type CapturedOfRun = (runId: string) => CapturedCallRecord[];

/** The graph's own entry: writing `{}` as it first leaves nothing of START to run (run-node#1247's double seed). */
const ENTRY = "__start__";

export async function replayOnce(
	target: ReplayTarget,
	found: CaseRecord,
	{
		id,
		through,
		priceOf,
		capturedOf,
	}: {
		id: string;
		through?: string;
		priceOf: PriceOfCall;
		capturedOf?: CapturedOfRun;
	},
): Promise<Omit<SampleRecord, "at">> {
	const { connection, assistantId } = target;
	const { threadId, start } = await threadAtNode(target, found);
	const fold = new SampleFold(priceOf);
	const startedMs = performance.now();
	const signal = AbortSignal.timeout(REPLAY_RUN_LIMIT_S * 1000);
	const parts: AsyncIterable<StreamPart> = RunStream.start(
		connection,
		threadId,
		{
			assistantId,
			...start,
			streamMode: ["events", "updates"],
			streamSubgraphs: true,
			streamResumable: false,
			metadata: { gbench_replay: id },
			// a nested node: its subgraph runs on to its end, the parent stops after it (node-replay#D6)
			interruptAfter: [through ?? (found.parent ?? found).node],
			config: {
				configurable: {
					...found.configurable,
					gbench: { replay: true, at: found.startedAt },
				},
			},
			signal,
		},
	);
	for await (const part of parts) fold.part(part);
	if (signal.aborted)
		throw new ReplayTooLong(
			`${id} ran past ${REPLAY_RUN_LIMIT_S} s on ${target.version.name}`,
			[`gbench version stop ${target.version.name}`],
		);
	// a nested node's subgraph ran on to its end: only the node's own output is kept, every call still is (node-replay#D6)
	const parentNode = found.parent?.node;
	const folded = fold.sample((node, namespace) =>
		parentNode
			? node === found.node ||
				(through !== undefined && !namespace.length && node !== parentNode)
			: true,
	);
	const captured =
		capturedOf && fold.runId
			? await settledCaptures(capturedOf, fold.runId, folded.calls.length)
			: [];
	const sample = {
		id,
		caseName: found.name,
		version: target.version.name,
		commit: target.version.commit,
		...(through ? { through } : {}),
		sources: found.input,
		...folded,
		calls: captured.length ? withSent(folded.calls, captured) : folded.calls,
		ms: Math.round(performance.now() - startedMs),
	};
	if (!fold.error) return sample;
	const { name, text } = fold.error;
	const failed = `${name ? `${name}: ` : ""}${text}`;
	const cause = outsideCauseOf(fold.error, captured);
	const next = [`gbench show case ${found.name}`];
	if (cause)
		throw new ReplayFailed(
			`${id} failed on ${target.version.name}, not its doing: ${cause} · ${failed}`,
			next,
		);
	throw new ReplayCrashed(
		`${id} failed on ${target.version.name}: ${failed}`,
		next,
		{ ...sample, failed },
	);
}

/**
 * A new thread holding the case's state, written as the node before it (a nested case: the parent's, then the subgraph's
 * under its pending task), and how the run starts there. Nothing is sent to a model yet: a write the server refuses is a
 * refusal (exit 2), never a failed sample.
 */
async function threadAtNode(
	target: ReplayTarget,
	found: CaseRecord,
): Promise<{ threadId: string; start: ReplayStart }> {
	const { connection } = target;
	const top = found.parent ?? found;
	const topValues = found.parent ? found.parent.values : found.input;
	try {
		const { thread_id: threadId } = await Threads.create(connection, {
			graph_id: found.graph,
		});
		if (top.asNode !== ENTRY)
			await Threads.writeState(connection, threadId, {
				values: {},
				asNode: ENTRY,
			});
		await Threads.writeState(connection, threadId, {
			values: topValues,
			asNode: top.asNode,
		});
		const state = await Threads.state(connection, threadId);
		const start = replayStartOf(found, state.next, target.version.name);
		if (found.parent) {
			const pending = state.tasks.find((task) => task.name === top.node);
			await Threads.writeState(connection, threadId, {
				values: found.input,
				asNode: found.asNode,
				checkpointNs: `${top.node}:${pending?.id}`,
			});
		}
		return { threadId, start };
	} catch (error) {
		if (!(error instanceof ServerRefused)) throw error;
		throw new ReplayRefused(
			`not replayable: ${target.version.name}'s server refused the case's state (${error.message})`,
			[`gbench show case ${found.name}`],
		);
	}
}

/** The run's captured calls once as many as the stream's are read, or none was captured, or the bound passed. */
async function settledCaptures(
	capturedOf: CapturedOfRun,
	runId: string,
	streamed: number,
): Promise<CapturedCallRecord[]> {
	const deadline = Date.now() + CAPTURE_SETTLE_MS;
	let captured = capturedOf(runId);
	while (
		captured.length &&
		captured.length < streamed &&
		Date.now() < deadline
	) {
		await new Promise((done) => setTimeout(done, 200));
		captured = capturedOf(runId);
	}
	return captured;
}

/** The records' captured calls of a run, the capture folder read first: what the version's server just sent. */
export function capturedOfRecords(records: Records): CapturedOfRun {
	return (runId) => {
		try {
			Calls.captured.readEvery(records);
		} catch {
			// a file the hook is writing, read half: what is stored so far is read
		}
		return records.captured.ofRun(runId);
	};
}
