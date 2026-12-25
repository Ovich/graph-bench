// Where the page lands and where `n` goes, one rule for both: the Runs page, which opens at the newest run, or the agent's
// last lab act (a send) when it is newer than that run. An act naming a run is no place of its own: app runs write no
// Activity, so the newest act is not the newest run (G-1, G-6). With nothing recorded nor done, the Experiments screen,
// where the way to a first version begins (runs-cases-waves#D36).
import type {
	ActivityRow,
	InstanceState,
	RunListing,
} from "@graph-bench/contracts";
import { newestActOf, type PageAddress, placeOf } from "../attention";

/** The run started last, of whichever graph. */
export const newestRunOf = (runs: RunListing[]): RunListing | undefined =>
	runs.reduce<RunListing | undefined>(
		(held, run) =>
			!held || Date.parse(run.startedAt) > Date.parse(held.startedAt)
				? run
				: held,
		undefined,
	);

/** The newest place; undefined while the state is unread. */
export function landingPlaceOf(
	state: InstanceState | null,
	rows: ActivityRow[],
): PageAddress | undefined {
	if (!state) return undefined;
	const newestRun = newestRunOf(state.runs);
	// a lab's act has no run to weigh: it wins when newer; an act naming a run or a graph is weighed by its run's start
	const act = newestActOf(rows.filter((row) => row.lab !== undefined));
	const labPlace = act && placeOf(act);
	if (
		labPlace &&
		(!newestRun || Date.parse(act.at) > Date.parse(newestRun.startedAt))
	)
		return labPlace;
	return newestRun ? { runs: true } : { lab: "" };
}
