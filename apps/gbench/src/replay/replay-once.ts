// One sample (node-replay#D5, #D6): a thread on the version's server, the case's state written as the node before it (a
// nested case: the parent's first, then the subgraph's under its pending task), run with no input up to the node, or
// `--through` a later one, with the recorded configurable and `gbench: {replay, at}`.
import { RunStream, type StreamPart, Threads } from "@graph-bench/langgraph";
import { Calls } from "../calls";
import type {
	CapturedCallRecord,
	CaseRecord,
	Records,
	SampleRecord,
} from "../records";
import { CAPTURE_SETTLE_MS, REPLAY_RUN_LIMIT_S } from "./consts";
import type { ReplayTarget } from "./replay-check";
import { ReplayFailed, ReplayRefused } from "./replay-refused";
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
	const thread = await Threads.create(connection, { graph_id: found.graph });
	const threadId = thread.thread_id;
	const top = found.parent ?? {
		node: found.node,
		values: found.input,
		asNode: found.asNode,
	};
	if (top.asNode !== ENTRY)
		await Threads.writeState(connection, threadId, {
			values: {},
			asNode: ENTRY,
		});
	await Threads.writeState(connection, threadId, {
		values: top.values,
		asNode: top.asNode,
	});
	const state = await Threads.state(connection, threadId);
	if (state.next.length !== 1 || state.next[0] !== top.node)
		throw new ReplayRefused(
			`not replayable: written as ${top.asNode}, ${found.graph} on ${target.version.name} runs next ${state.next.join(", ") || "nothing"}, not ${top.node}`,
			[`gbench show case ${found.name}`],
		);
	if (found.parent) {
		const pending = state.tasks.find((task) => task.name === top.node);
		await Threads.writeState(connection, threadId, {
			values: found.input,
			asNode: found.asNode,
			checkpointNs: `${top.node}:${pending?.id}`,
		});
	}
	const fold = new SampleFold(priceOf);
	const startedMs = performance.now();
	const signal = AbortSignal.timeout(REPLAY_RUN_LIMIT_S * 1000);
	const parts: AsyncIterable<StreamPart> = RunStream.start(
		connection,
		threadId,
		{
			assistantId,
			input: null,
			streamMode: ["events", "updates"],
			streamSubgraphs: true,
			streamResumable: false,
			metadata: { gbench_replay: id },
			// a nested node: its subgraph runs on to its end, the parent stops after it (node-replay#D6)
			interruptAfter: [through ?? top.node],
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
		throw new ReplayFailed(
			`${id} ran past ${REPLAY_RUN_LIMIT_S} s on ${target.version.name}`,
			[`gbench version stop ${target.version.name}`],
		);
	if (fold.error)
		throw new ReplayFailed(
			`${id} failed on ${target.version.name}: ${fold.error}`,
			[`gbench show case ${found.name}`],
		);
	// a nested node's subgraph ran on to its end: only the node's own output is kept, every call still is (node-replay#D6)
	const parentNode = found.parent?.node;
	const folded = fold.sample((node, namespace) =>
		parentNode
			? node === found.node ||
				(through !== undefined && !namespace.length && node !== parentNode)
			: true,
	);
	const calls =
		capturedOf && fold.runId
			? withSent(
					folded.calls,
					await settledCaptures(capturedOf, fold.runId, folded.calls.length),
				)
			: folded.calls;
	return {
		id,
		caseName: found.name,
		version: target.version.name,
		commit: target.version.commit,
		...(through ? { through } : {}),
		sources: found.input,
		...folded,
		calls,
		ms: Math.round(performance.now() - startedMs),
	};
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
			Calls.captured.readNow(records, {
				folder: records.project.captureFolder,
			});
		} catch {
			// a file the hook is writing, read half: what is stored so far is read
		}
		return records.captured.ofRun(runId);
	};
}
