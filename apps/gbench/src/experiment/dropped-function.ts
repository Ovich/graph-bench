// A function the capture dropped from a run's input is what a replay can't give back: its paths, and an early failure
// that calls one tied to it, with the fix (T137).

import { REPLAYABLE_GRAPHS_HINT } from "../lib/replayable-graphs-hint";
import { type CaseRecord, functionPathsOf, type Records } from "../records";

/**
 * T137: an error that calls what the capture dropped as a function (`frame.endWith is not a function` and a dropped
 * `input.handed.frame.endWith`), tied to it, with the fix; undefined for any other.
 */
export function droppedFunctionWords(
	why: string,
	functions: readonly string[],
): string | undefined {
	const called = /([\w$.]+) is not a function/.exec(why)?.[1];
	const name = called?.split(".").at(-1);
	const path =
		name &&
		functions.find(
			(each) => each.endsWith(`.${called}`) || each.endsWith(`.${name}`),
		);
	return path
		? `the replays call ${path}, a function dropped at capture ${REPLAYABLE_GRAPHS_HINT}\nfill: ${path} as data in the input your app gives the graph, then record its runs again`
		: undefined;
}

/** The dropped paths a replay may have called: the functions, where the kinds were kept; every dropped path of a record
 * from before them (T137 follow-up: the client's records). */
export const callablePathsOf = ({
	dropped = [],
	droppedKinds,
}: {
	dropped?: readonly string[];
	droppedKinds?: Record<string, string>;
}): string[] => (droppedKinds ? functionPathsOf(droppedKinds) : [...dropped]);

/** The dropped paths these cases' replays may have called (T137). */
export const droppedFunctionsOf = (
	records: Records,
	cases: readonly CaseRecord[],
): string[] => [
	...new Set(
		cases.flatMap(({ taskId }) => {
			const entry = records.entries.get(taskId);
			return entry ? callablePathsOf(entry) : [];
		}),
	),
];
