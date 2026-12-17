// compare (the compare spec): two versions of an experiment judged blind, pair by pair, by agents that wrote neither. Hides
// the lot, the judges' files and their picks, the statistics and their words. Reads what `lab/` sent and the experiment's
// versions and rubric; neither imports it.

import {
	calibrationLabelled,
	calibrationView,
	trustOf,
	withoutBaselinePicks,
} from "./calibration";
import { comparisonsIn } from "./compare-overview";
import { comparisonDetail } from "./compare-reads";
import {
	overviewFor,
	shownBaseline,
	shownComparison,
	shownVersion,
} from "./compare-show";

export { calibrateVerb } from "./calibrate-verb";
export { goldenVerb } from "./golden-verb";
export { compareVerb } from "./compare-verb";
export { confirmVerb } from "./confirm-verb";

export const Compare = {
	/** The read API: an experiment's versions, comparisons and decisions; one comparison with its pairs. */
	in: comparisonsIn,
	detail: comparisonDetail,
	/** `show compare:<n>[/<pair>]`, `show baseline`, `show v12`, as the page shows them. */
	show: shownComparison,
	baseline: shownBaseline,
	version: shownVersion,
	/** `show exp:<n>`'s part from the comparisons: counts, baseline, comparisons and versions a line each, the rubrics. */
	overview: overviewFor,
	/** A comparison of the baseline without its pairs while the person labels calibration pairs: its picks would tell. */
	hidden: withoutBaselinePicks,
	/** The person's calibration of the graders, per criterion: the page's view, one label, and a criterion's trust. */
	calibration: calibrationView,
	label: calibrationLabelled,
	trust: trustOf,
};
