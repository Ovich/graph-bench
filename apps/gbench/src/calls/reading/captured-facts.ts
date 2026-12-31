// What the hook saw of a call beyond its request and response, as the contracts word it (capture-hook#D4, D24).
import type {
	CapturedAttempt,
	CapturedCallFacts,
} from "@graph-bench/contracts";
import type { CapturedCallRecord } from "../../records/reader";
import type { CapturedCall } from "./captured-join";

const msBetween = (from: string, to: string | undefined): number | undefined =>
	to === undefined ? undefined : Date.parse(to) - Date.parse(from);

function attemptOf(call: CapturedCallRecord): CapturedAttempt {
	const tookMs = msBetween(call.startedAt, call.doneAt);
	return {
		retry: call.retry,
		...(call.status === undefined ? {} : { status: call.status }),
		...(call.error ? { error: call.error } : {}),
		sentAt: call.startedAt,
		...(tookMs === undefined ? {} : { tookMs }),
	};
}

export function capturedFactsOf(captured: CapturedCall): CapturedCallFacts {
	const { last } = captured;
	const firstByteMs = msBetween(last.startedAt, last.firstByteAt);
	const tookMs = msBetween(last.startedAt, last.doneAt);
	return {
		host: last.host,
		path: last.path,
		...(last.status === undefined ? {} : { status: last.status }),
		attempts: captured.attempts.map(attemptOf),
		sentAt: captured.attempts[0]?.startedAt ?? last.startedAt,
		...(firstByteMs === undefined ? {} : { firstByteMs }),
		...(tookMs === undefined ? {} : { tookMs }),
		...(last.taskId ? { taskId: last.taskId } : {}),
		...(last.error ? { error: last.error } : {}),
		requestHeaders: last.requestHeaders,
		responseHeaders: last.responseHeaders ?? {},
	};
}
