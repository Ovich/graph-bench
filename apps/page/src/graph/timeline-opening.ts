// When the timeline opens by itself (graph-bench-state#D13, #D28): parallel branches, or a call over 3× the run's
// median when the run made 3 calls or more. Decided per run when its view loads; collapsed otherwise.
import type { RunTask } from "@graph-bench/contracts";

/** A call this many times the run's median is slow (graph-bench-state#D13). */
export const SLOW_CALL_FACTOR = 3;
/** Below this many calls, no call is called slow (graph-bench-state#D28). */
export const SLOW_CALL_MIN_CALLS = 3;

export type TimelineOpening = "parallel branches" | "a slow call" | null;

function median(values: number[]): number {
	const sorted = [...values].sort((left, right) => left - right);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2
		? (sorted[middle] ?? 0)
		: ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/** Two tasks of one namespace in one step ran side by side. */
function hasParallelBranches(tasks: RunTask[]): boolean {
	const seen = new Set<string>();
	for (const task of tasks) {
		const key = `${task.namespace}|${task.step}`;
		if (seen.has(key)) return true;
		seen.add(key);
	}
	return false;
}

/** Why the timeline opens by itself, or null to stay collapsed. */
export function timelineOpeningOf(
	tasks: RunTask[],
	callMs: number[],
): TimelineOpening {
	if (hasParallelBranches(tasks)) return "parallel branches";
	if (callMs.length < SLOW_CALL_MIN_CALLS) return null;
	const typical = median(callMs);
	return callMs.some((ms) => ms > SLOW_CALL_FACTOR * typical)
		? "a slow call"
		: null;
}
