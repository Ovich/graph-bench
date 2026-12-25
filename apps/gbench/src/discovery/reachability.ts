// A server's reachability over time (plan D12): one pure step per watch tick, the clock injected.
import { CANT_REACH_AFTER_MS, MISSES_BEFORE_DOWN } from "./consts";

export type Reachability =
	/** `misses`: consecutive failed checks while still counted up (hysteresis, below `MISSES_BEFORE_DOWN`). */
	| {
			kind: "up";
			answeredAt: number;
			misses?: number;
			/** Which question it answered, in the order they were sent: a brief takes no answer to one sent before it asked. */
			question?: number;
	  }
	| { kind: "reloading"; lastAnswerAt: number }
	| { kind: "cant-reach"; lastAnswerAt: number }
	| { kind: "unhealthy" }
	/** V9-2: it answers, but not as an Agent Server: never read as silence. */
	| { kind: "not-agent-server" }
	| { kind: "needs-credentials" };

/** What one liveness check found. */
export type ProbeOutcome =
	| "answered"
	| "unhealthy"
	| "not-agent-server"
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
		case "not-agent-server":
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
	// One slow or refused check is no change: an up server leaves up only after MISSES_BEFORE_DOWN in a row.
	if (
		previous.kind === "up" &&
		(outcome === "silent" ||
			outcome === "unhealthy" ||
			outcome === "not-agent-server")
	) {
		const misses = (previous.misses ?? 0) + 1;
		if (misses < MISSES_BEFORE_DOWN)
			return { kind: "up", answeredAt: previous.answeredAt, misses };
	}
	switch (outcome) {
		case "answered":
			return { kind: "up", answeredAt: now };
		case "unhealthy":
			return { kind: "unhealthy" };
		case "not-agent-server":
			return { kind: "not-agent-server" };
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

/**
 * A state read back from the records at the instance's start (R1), as old as the instance before it: down states keep
 * counting from long ago, and one first check without an answer ends an up one.
 */
export function reachabilityFromRecord(
	state: string | undefined,
): Reachability {
	switch (state) {
		case "cant-reach":
			return { kind: "cant-reach", lastAnswerAt: 0 };
		// its first check without an answer is a change, or the record would say reloading for good
		case "reloading":
			return { kind: "reloading", lastAnswerAt: 0 };
		case "unhealthy":
			return { kind: "unhealthy" };
		case "not-agent-server":
			return { kind: "not-agent-server" };
		case "needs-credentials":
			return { kind: "needs-credentials" };
		default:
			return { kind: "up", answeredAt: 0, misses: MISSES_BEFORE_DOWN - 1 };
	}
}
