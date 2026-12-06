import type { InstanceState } from "@graph-bench/contracts";

/** What the page knows of the instance: the last state it answered, and whether it still answers (grounding#D20). */
export interface BenchConnection {
	lastState: InstanceState | null;
	disconnected: boolean;
	/** Consecutive polls that got no answer; the page reads disconnected only from `POLLS_MISSED_BEFORE_DISCONNECTED`. */
	missed: number;
}

export type StatePollOutcome =
	| { kind: "answered"; state: InstanceState }
	| { kind: "unreachable" }
	| { kind: "session-ended" };

export const POLL_INTERVAL_MS = 2_000;
export const POLL_TIMEOUT_MS = 4_000;
/** One slow or aborted poll is no disconnect: the dot greys only after this many in a row. */
export const POLLS_MISSED_BEFORE_DISCONNECTED = 3;

export const initialConnection: BenchConnection = {
	lastState: null,
	disconnected: false,
	missed: 0,
};

/** An unreachable bench keeps what was shown; a fresh answer replaces it. */
export function connectionAfter(
	previous: BenchConnection,
	outcome: StatePollOutcome,
): BenchConnection {
	switch (outcome.kind) {
		case "answered":
			return { lastState: outcome.state, disconnected: false, missed: 0 };
		case "unreachable": {
			const missed = previous.missed + 1;
			return {
				lastState: previous.lastState,
				disconnected: missed >= POLLS_MISSED_BEFORE_DISCONNECTED,
				missed,
			};
		}
		case "session-ended":
			return previous;
	}
}

export async function pollInstanceState(): Promise<StatePollOutcome> {
	try {
		const response = await fetch("/api/state", {
			signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
		});
		if (response.status === 401) return { kind: "session-ended" };
		if (!response.ok) return { kind: "unreachable" };
		return {
			kind: "answered",
			state: (await response.json()) as InstanceState,
		};
	} catch {
		return { kind: "unreachable" };
	}
}
