// One sample (node-replay#D5, #D6): a thread on the version's server, the case's state written as the node before it (a
// nested case: the parent's first, then the subgraph's under its pending task), run with no input up to the node, or
// `--through` a later one, with the recorded configurable and `gbench: {replay, at}`.
import { RunStream, type StreamPart, Threads } from "@graph-bench/langgraph";
import type { CaseRecord, SampleRecord } from "../records";
import { REPLAY_RUN_LIMIT_S } from "./consts";
import type { ReplayTarget } from "./replay-check";
import { ReplayFailed, ReplayRefused } from "./replay-refused";
import { type PriceOfCall, SampleFold } from "./sample-fold";

/** The graph's own entry: writing `{}` as it first leaves nothing of START to run (run-node#1247's double seed). */
const ENTRY = "__start__";

export async function replayOnce(
	target: ReplayTarget,
	found: CaseRecord,
	{
		id,
		through,
		priceOf,
	}: { id: string; through?: string; priceOf: PriceOfCall },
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
	return {
		id,
		caseName: found.name,
		version: target.version.name,
		commit: target.version.commit,
		...(through ? { through } : {}),
		sources: found.input,
		...fold.sample(),
		ms: Math.round(performance.now() - startedMs),
	};
}
