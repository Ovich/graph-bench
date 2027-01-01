// The cases of an experiment's file, in its order: those with a run are what a version can be tried on; one without is said
// apart, and counts nowhere until a run fills it (runs-page, "Cases are named").
import type { ListedCase, OverviewExperiment } from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import type { Stands } from "./case-cover";

type Listed = Pick<OverviewExperiment, "everyCase">;
type Unnamed = Pick<OverviewExperiment, "unnamed">;

export const NO_RUN = "no run yet";

/** What the cases that wait for a run are told by: `8 threads not named yet` once some came in. */
export const noRunWordsOf = ({ unnamed }: Unnamed): string =>
	unnamed ? `${countOf(unnamed.count, "thread")} not named yet` : NO_RUN;

export const casesWithNoRun = ({ everyCase }: Listed): ListedCase[] =>
	everyCase.filter(({ run }) => !run);

/** Where a version stands on the cases of its list that have a run: those of another comparison are in that one's. */
export const standsOnRuns = (
	stands: Stands | undefined,
	everyCase: readonly ListedCase[],
): Stands =>
	(stands ?? everyCase.map(() => "not tried" as const)).filter(
		(stand, at) =>
			stand !== "in another comparison" &&
			(everyCase[at]?.run ?? !everyCase[at]),
	);

/** What a case is told by beside its name: what it should show, else what its run opens with. */
export const shownByCase = ({ shows, opens }: ListedCase) =>
	shows ?? (opens && `“${opens}”`);

/** `12 cases`; `5 cases, 2 more with no run yet`; `3 cases, no run yet`; `5 of 7 cases, 3 threads not named yet`. */
export function listedWordsOf(
	experiment: Listed & Unnamed & Pick<OverviewExperiment, "recorded">,
): string {
	const { recorded } = experiment;
	const open = casesWithNoRun(experiment).length;
	if (!open) return countOf(recorded, "case");
	if (experiment.unnamed)
		return `${recorded ? `${recorded} of ` : ""}${countOf(recorded + open, "case")}, ${noRunWordsOf(experiment)}`;
	return recorded
		? `${countOf(recorded, "case")}, ${open} more with ${NO_RUN}`
		: `${countOf(open, "case")}, ${NO_RUN}`;
}
