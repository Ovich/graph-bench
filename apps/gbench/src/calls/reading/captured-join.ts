// A run's captured calls laid against the stream's model calls (capture-hook#D7, #D23, D34b): a captured call attaches to
// the stream call that carries the same message id, else to the one of the same run, namespace and node, in order of
// start within that triple. A captured call no stream call matches (a node's own ping, say) stands alone under its run;
// the task id is for display only. What a caller reads is `Calls.captured`.
import type {
	CallRecord,
	CapturedCallRecord,
	RecordsReader,
	RunRef,
} from "../../records/reader";
import { capturedMessageIdOf } from "./captured-reply";
import { pathOfNamespace } from "./namespace-path";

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

/** The message id the stream saw for a call (its end's, else its first chunk's); undefined when it saw none. */
function streamMessageIdOf(call: CallRecord): string | undefined {
	const fromEnd = (call.response as { messageId?: unknown } | undefined)
		?.messageId;
	const fromChunk = (call.params as { messageId?: unknown } | undefined)
		?.messageId;
	const id = typeof fromEnd === "string" ? fromEnd : fromChunk;
	return typeof id === "string" ? id : undefined;
}

const capturedOfRun = (
	records: RecordsReader,
	run: RunRef,
): CapturedCallRecord[] => {
	const held = records.runs.factsOf(run);
	return held ? records.captured.ofRun(held.runId) : [];
};

/** The run's model calls, joined: the stream's in their order, each with its captured call when there is one, then the captured calls alone. */
export function joinedCallsOf(
	records: RecordsReader,
	run: RunRef,
	/** The run's rows, where its caller has read them. */
	ofStream: readonly CallRecord[] = records.calls.of(run),
	ofHook: CapturedCallRecord[] = capturedOfRun(records, run),
): JoinedCall[] {
	const streamCalls = ofStream.filter(
		(call) => call.kind === "model" && call.n !== undefined,
	);
	const captured = callsOfAttempts(ofHook);
	const joinedTo = new Map<number, CapturedCall>();
	const taken = new Set<CapturedCall>();
	// the message id first: it says which call a captured one is, whatever else the node called around it
	const idsOfCaptured = new Map(
		// only a stream's call asks for them: an app run's responses are not decompressed for nothing
		(streamCalls.length ? captured : []).map((call) => [
			call,
			new Set(
				call.attempts.map(capturedMessageIdOf).filter((id) => id !== undefined),
			),
		]),
	);
	for (const call of streamCalls) {
		const id = streamMessageIdOf(call);
		const match =
			id === undefined
				? undefined
				: captured.find(
						(held) => !taken.has(held) && idsOfCaptured.get(held)?.has(id),
					);
		if (match && call.n !== undefined) {
			joinedTo.set(call.n, match);
			taken.add(match);
		}
	}
	// then, for the calls without one, order within the namespace and node
	for (const call of streamCalls) {
		if (call.n === undefined || joinedTo.has(call.n)) continue;
		const triple = JSON.stringify([call.node, call.path]);
		const match = captured.find(
			(held) =>
				!taken.has(held) &&
				tripleOf(held.last.node, held.last.checkpointNs) === triple,
		);
		if (match) {
			joinedTo.set(call.n, match);
			taken.add(match);
		}
	}
	const alone = captured
		.filter((call) => !taken.has(call))
		.sort((left, right) =>
			left.last.startedAt.localeCompare(right.last.startedAt),
		)
		.map((call) => ({ captured: call }));
	return [
		...streamCalls.map((call) => ({
			streamN: call.n,
			captured: call.n === undefined ? undefined : joinedTo.get(call.n),
		})),
		...alone,
	];
}
