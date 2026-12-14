// compare (the compare spec): two versions of an experiment judged blind, pair by pair, by agents that wrote neither. Hides
// the lot, the judges' files and their picks, the statistics and their words. Reads what `lab/` sent and the experiment's
// versions and rubric; neither imports it.
import { comparisonsIn } from "./compare-overview";
import { comparisonDetail } from "./compare-reads";
import { linesOf, shownComparison } from "./compare-show";
import {
	blindActed,
	blindJudging,
	withoutJudged,
	withoutWords,
} from "./human-judging";

export { compareVerb } from "./compare-verb";

export const Compare = {
	/** The read API: an experiment's versions, comparisons and decisions; one comparison with its pairs. */
	in: comparisonsIn,
	detail: comparisonDetail,
	/** `show compare:<n>[/<pair>]`, and the versions' lines of `show exp:<n>`. */
	show: shownComparison,
	lines: linesOf,
	/** The human as a judge: what they judge now, one act of theirs, and what no page is told meanwhile. */
	judging: blindJudging,
	judge: blindActed,
	hidden: withoutJudged,
	hiddenRow: withoutWords,
};
