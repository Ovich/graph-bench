import type { InstanceState } from "@graph-bench/contracts";

/** What the page knows of the instance: the last state it answered, and whether it still answers (grounding#D20). */
export interface BenchConnection {
	lastState: InstanceState | null;
	disconnected: boolean;
	/** Polls refused since the last answer; the page reads disconnected only from `POLLS_MISSED_BEFORE_DISCONNECTED`. */
	missed: number;
	/** When it last answered, and for how long polls have run out since (ms): a busy bench, not a stopped one. */
	answeredAt?: number;
	silentMs: number;
}

type StatePollOutcome =
	| { kind: "answered"; state: InstanceState }
	| { kind: "unreachable" }
	| { kind: "timedOut" };

export const POLL_INTERVAL_MS = 2_000;
/** The longest wait between two asks of a bench that refuses: a restart is seen within it. */
const REFUSED_WAIT_MOST_MS = 16_000;

/** How long until the next ask, after `missed` refusals in a row: twice as long each time, up to 16 s, so that a bench
 * restarting fills the console with no line every 2 s (T127, V2-25); an answer brings it back to every 2 s. */
export const waitAfterMissed = (missed: number): number =>
	Math.min(POLL_INTERVAL_MS * 2 ** missed, REFUSED_WAIT_MOST_MS);
/** A poll still unanswered this long is the bench's silence, said; the poll goes on waiting (V2-3). */
export const POLL_SILENT_AFTER_MS = 4_000;
/** An instance being replaced refuses for a moment: the dot greys only after this many refusals. */
const POLLS_MISSED_BEFORE_DISCONNECTED = 3;
/** A silence this long is said. */
export const SILENCE_SAID_AFTER_MS = 60_000;

export const initialConnection: BenchConnection = {
	lastState: null,
	disconnected: false,
	missed: 0,
	silentMs: 0,
};

/** A bench that refuses or keeps silent keeps what was shown; a fresh answer replaces it. Only a refusal is a step to disconnected. */
export function connectionAfter(
	previous: BenchConnection,
	outcome: StatePollOutcome,
	now = Date.now(),
): BenchConnection {
	switch (outcome.kind) {
		case "answered":
			return {
				lastState: outcome.state,
				disconnected: false,
				missed: 0,
				answeredAt: now,
				silentMs: 0,
			};
		case "timedOut": {
			const answeredAt = previous.answeredAt ?? now;
			return { ...previous, answeredAt, silentMs: now - answeredAt };
		}
		case "unreachable": {
			const missed = previous.missed + 1;
			return {
				...previous,
				disconnected: missed >= POLLS_MISSED_BEFORE_DISCONNECTED,
				missed,
			};
		}
	}
}

/** One read of the state, waited for however long it takes: a slow bench answers late, never aborted (V2-3). */
export async function pollInstanceState(): Promise<StatePollOutcome> {
	try {
		const response = await fetch("/api/state");
		if (!response.ok) return { kind: "unreachable" };
		return {
			kind: "answered",
			state: (await response.json()) as InstanceState,
		};
	} catch {
		return { kind: "unreachable" };
	}
}
