// compare (the compare spec): two versions of an experiment judged blind, pair by pair, by agents that wrote neither. Hides
// the lot, the judges' files and their picks, the statistics and their words. Reads what `lab/` sent and the experiment's
// versions and rubric; neither imports it.
import { comparisonsIn } from "./compare-overview";
import { comparisonDetail } from "./compare-reads";

export { compareVerb } from "./compare-verb";

export const Compare = {
	/** The read API: an experiment's versions, comparisons and decisions; one comparison with its pairs. */
	in: comparisonsIn,
	detail: comparisonDetail,
};
