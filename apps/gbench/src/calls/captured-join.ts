// A run's captured calls laid against the stream's model calls (capture-hook#D7, #D23): a captured call attaches to the
// stream call of the same run, namespace and node, in order of start within that triple. A captured call no stream call
// matches stands alone under its run; the task id is for display only. What a caller reads is `Calls.captured`.
import type { CapturedCallRecord, Records } from "../records";
import { type CallsRun, pathOfNamespace } from "./call-fold";

/** A captured call and the attempts the SDK made for it: each retry is its own captured call, the last one is what answered. */
export interface CapturedCall {
	/** The last attempt, the one the stream's call saw. */
	last: CapturedCallRecord;
	/** Every attempt, the first first. */
	attempts: CapturedCallRecord[];
}

export interface JoinedCall {
	/** The stream's model call number (`n`), absent for a call `seen by the hook only`. */
	streamN?: number;
	captured?: CapturedCall;
}

const tripleOf = (node: string | undefined, checkpointNs: string | undefined) =>
	JSON.stringify([node ?? "", pathOfNamespace([checkpointNs ?? ""])]);

/** The attempts grouped into calls: a call with a retry count above 0 belongs to the call before it in its triple. */
function callsOfAttempts(captured: CapturedCallRecord[]): CapturedCall[] {
	const calls: CapturedCall[] = [];
	const lastOfTriple = new Map<string, CapturedCall>();
	for (const attempt of captured) {
		const triple = tripleOf(attempt.node, attempt.checkpointNs);
		const earlier = lastOfTriple.get(triple);
		if (attempt.retry > 0 && earlier) {
			earlier.attempts.push(attempt);
			earlier.last = attempt;
			continue;
		}
		const call = { last: attempt, attempts: [attempt] };
		calls.push(call);
		lastOfTriple.set(triple, call);
	}
	return calls;
}

/** The run's model calls, joined: the stream's in their order, each with its captured call when there is one, then the captured calls alone. */
export function joinedCallsOf(records: Records, run: CallsRun): JoinedCall[] {
	const held = records.runs.get(run);
	const streamCalls = records.calls
		.of(run)
		.filter((call) => call.kind === "model" && call.n !== undefined);
	const captured = held
		? callsOfAttempts(records.captured.ofRun(held.runId))
		: [];
	const queues = new Map<string, CapturedCall[]>();
	for (const call of captured) {
		const triple = tripleOf(call.last.node, call.last.checkpointNs);
		queues.set(triple, [...(queues.get(triple) ?? []), call]);
	}
	const joined: JoinedCall[] = streamCalls.map((call) => ({
		streamN: call.n,
		captured: queues.get(JSON.stringify([call.node, call.path]))?.shift(),
	}));
	const alone = [...queues.values()]
		.flat()
		.sort((left, right) =>
			left.last.startedAt.localeCompare(right.last.startedAt),
		)
		.map((call) => ({ captured: call }));
	return [...joined, ...alone];
}
