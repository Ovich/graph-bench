// A verb's wait on a run (D20): its end, or the bound, told apart by whether stream parts arrived meanwhile.
import { EXIT, type ExitCode, type RunStatus } from "@graph-bench/contracts";
import { WAIT_POLL_MS } from "./consts";

export type WaitOutcome =
	| "success"
	| "error"
	| "interrupted"
	/** Settled without an end read: its server lost it, or the instance stopped while it ran. */
	| "unknown"
	/** Its recording stopped while it ran (recording#D4). */
	| "cut"
	| "running"
	| "no-progress"
	| "unreachable";

interface WaitedRun {
	status(): RunStatus | undefined;
	parts(): number;
	unreachable(): boolean;
}

function endedAs(status: RunStatus | undefined): WaitOutcome | undefined {
	switch (status) {
		case "success":
			return "success";
		case "error":
		case "timeout":
			return "error";
		case "interrupted":
			return "interrupted";
		case "unknown":
			return "unknown";
		case "cut":
			return "cut";
		case "pending":
		case "running":
		case undefined:
			return undefined;
	}
}

/** Returns at the run's end, when its server can't be reached, or at the bound: running (parts arrived) or no-progress. */
export async function waitForRun(
	run: WaitedRun,
	forMs: number,
	pollMs = WAIT_POLL_MS,
): Promise<WaitOutcome> {
	const partsAtStart = run.parts();
	const deadline = performance.now() + forMs;
	for (;;) {
		const ended = endedAs(run.status());
		if (ended) return ended;
		if (run.unreachable()) return "unreachable";
		if (performance.now() >= deadline)
			return run.parts() > partsAtStart ? "running" : "no-progress";
		await Bun.sleep(
			Math.min(pollMs, Math.max(0, deadline - performance.now())),
		);
	}
}

export const exitOfWait: Record<WaitOutcome, ExitCode> = {
	success: EXIT.done,
	error: EXIT.failed,
	running: EXIT.stillRunning,
	"no-progress": EXIT.noProgress,
	unreachable: EXIT.serverUnreachable,
	interrupted: EXIT.interrupted,
	unknown: EXIT.failed,
	cut: EXIT.failed,
};
