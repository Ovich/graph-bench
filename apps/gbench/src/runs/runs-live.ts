// The runs recording now, as the brief says them (doc 1374): the page's "N runs live" counts the same runs, a parity row.
import type { Records } from "../records";
import { runsInProgress } from "./app-runs";

export interface RunsLive {
	count: number;
	/** `<graph>/<run>`, newest first. */
	runs: string[];
}

export function runsLiveOf(records: Records): RunsLive {
	const runs = runsInProgress(records).map(
		(run) => `${run.graphId}/${run.name}`,
	);
	return { count: runs.length, runs };
}

/** `runs live: 2 (application/r235, brief_phase/r172)`; nothing while none runs, so an idle brief is unchanged. */
export const runsLiveLineOf = ({ count, runs }: RunsLive): string[] =>
	count > 0 ? [`runs live: ${count} (${runs.join(", ")})`] : [];
