// A server's reachability over time (plan D12): one pure step per watch tick, the clock injected.
import { CANT_REACH_AFTER_MS } from "./consts";

export type Reachability =
	| { kind: "up"; answeredAt: number }
	| { kind: "reloading"; lastAnswerAt: number }
	| { kind: "cant-reach"; lastAnswerAt: number }
	| { kind: "unhealthy" }
	| { kind: "needs-credentials" };

/** What one liveness check found. */
export type ProbeOutcome =
	| "answered"
	| "unhealthy"
	| "needs-credentials"
	| "silent";

function lastAnswerOf(previous: Reachability, now: number): number {
	switch (previous.kind) {
		case "reloading":
		case "cant-reach":
			return previous.lastAnswerAt;
		case "up":
			return previous.answeredAt;
		case "unhealthy":
		case "needs-credentials":
			return now;
	}
}

/** The next state after one check: silent for under 5 s since the last answer is reloading, then can't reach. */
export function nextReachability(
	previous: Reachability,
	outcome: ProbeOutcome,
	now: number,
): Reachability {
	switch (outcome) {
		case "answered":
			return { kind: "up", answeredAt: now };
		case "unhealthy":
			return { kind: "unhealthy" };
		case "needs-credentials":
			return { kind: "needs-credentials" };
		case "silent": {
			const lastAnswerAt = lastAnswerOf(previous, now);
			return now - lastAnswerAt < CANT_REACH_AFTER_MS
				? { kind: "reloading", lastAnswerAt }
				: { kind: "cant-reach", lastAnswerAt };
		}
	}
}

/** A state read back from the records at the instance's start (R1): down states keep counting from long ago. */
export function reachabilityFromRecord(
	state: string | undefined,
	now: number,
): Reachability {
	switch (state) {
		case "cant-reach":
		case "reloading":
			return { kind: "cant-reach", lastAnswerAt: 0 };
		case "unhealthy":
			return { kind: "unhealthy" };
		case "needs-credentials":
			return { kind: "needs-credentials" };
		default:
			return { kind: "up", answeredAt: now };
	}
}
