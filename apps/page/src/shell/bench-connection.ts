import type { InstanceState } from "@graph-bench/contracts";

/** What the page knows of the instance: the last state it answered, and whether it still answers (grounding#D20). */
export interface BenchConnection {
	lastState: InstanceState | null;
	disconnected: boolean;
}

export type StatePollOutcome =
	| { kind: "answered"; state: InstanceState }
	| { kind: "unreachable" }
	| { kind: "session-ended" };

export const POLL_INTERVAL_MS = 2_000;
export const POLL_TIMEOUT_MS = 1_500;

export const initialConnection: BenchConnection = {
	lastState: null,
	disconnected: false,
};

/** An unreachable bench keeps what was shown; a fresh answer replaces it. */
export function connectionAfter(
	previous: BenchConnection,
	outcome: StatePollOutcome,
): BenchConnection {
	switch (outcome.kind) {
		case "answered":
			return { lastState: outcome.state, disconnected: false };
		case "unreachable":
			return { lastState: previous.lastState, disconnected: true };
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
