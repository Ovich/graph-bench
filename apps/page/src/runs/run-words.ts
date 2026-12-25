// How a run is said on one line: how it stands, how long it took, what it cost.
import type { RangeRun, RunStatus } from "@graph-bench/contracts";
import { denseDollarsOf, MISSING } from "../lib/amount-words";

/** How a run stands in a word, and the tone it is said in: waiting on a person is no error. */
export function standingOf(status: RunStatus): {
	words: string;
	tone?: "err" | "wait" | "live";
} {
	switch (status) {
		case "success":
			return { words: "finished" };
		case "error":
			return { words: "failed", tone: "err" };
		case "timeout":
			return { words: "timed out", tone: "err" };
		case "interrupted":
			return { words: "waiting for an answer", tone: "wait" };
		case "running":
			return { words: "running", tone: "live" };
		case "pending":
			return { words: "not started yet", tone: "live" };
		case "cut":
			return { words: "cut by stop", tone: "wait" };
		case "unknown":
			return { words: "its end is not known" };
		default: {
			const unknown: never = status;
			throw new Error(`a run stands an unknown way: ${String(unknown)}`);
		}
	}
}

export const isGoing = ({ status }: Pick<RangeRun, "status">) =>
	status === "running" || status === "pending";

/** `3.9 s`, `1 min 12 s`, `2 h 5 min`. */
export function tookWordsOf(ms: number): string {
	const seconds = Math.round(ms / 1000);
	if (ms < 59_950) return `${(ms / 1000).toFixed(1)} s`;
	const minutes = Math.floor(seconds / 60);
	return minutes < 60
		? `${minutes} min ${seconds % 60} s`
		: `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** A run's time, so far while it goes; `—` when it ended and no end was recorded. */
export function runTimeWords(
	run: Pick<RangeRun, "status" | "startedAt" | "endedAt">,
	now: number,
): string {
	const from = Date.parse(run.startedAt);
	if (run.endedAt) return tookWordsOf(Date.parse(run.endedAt) - from);
	return isGoing(run)
		? `${tookWordsOf(Math.max(0, now - from))} so far`
		: MISSING;
}

/** What runs cost and, on hover, exactly, or why it is not known: a part that has no price is said, never left out. */
export function costWordsOf(cost: {
	calls: number;
	cost: number | null;
	notPriced: number;
}): { shown: string; title?: string } {
	if (cost.cost === null)
		return {
			shown: MISSING,
			title: cost.calls
				? "no call of it has a price"
				: "the calls it made were not kept",
		};
	if (cost.calls === 0) return { shown: "$0", title: "no model call" };
	const { shown, exact } = denseDollarsOf(cost.cost);
	if (cost.notPriced === 0) return { shown, title: exact };
	return {
		shown: `${shown}+`,
		title: `${exact ?? shown}, and ${cost.notPriced} of its ${cost.calls} calls have no price`,
	};
}
