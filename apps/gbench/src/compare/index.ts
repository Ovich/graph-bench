// compare (node-replay §3 compare): two versions of an experiment judged blind on the samples its rounds replayed, criterion
// by criterion, by judges that wrote neither, by programs, and by both. Hides the pairs, the judges' files and answers,
// readers and checks, the statistics. Reads the experiment through `ExperimentReads`; experiment/ never imports it.
import { selfCommand } from "../lib/self-command";
import type { Records } from "../records";
import { rubricCheckFault } from "./checks";
import { comparisonState, filesWaiting, judgesRead } from "./comparison-state";

export { type CalibrationReads, calibrateVerbOf } from "./calibrate-verb";
export {
	type CalibratedExperiment,
	calibrationActed,
	calibrationView,
	judgesOf,
} from "./calibration";
export { caseSummariesOf, readingTalliesOf } from "./case-summaries";
export { compareVerbOf, type ExperimentReads } from "./compare-verb";
export { isComparisonAddress, showComparisonAnswer } from "./comparison-show";
export { confirmVerbOf } from "./confirm-verb";
export { decideVerbOf, restingComparison } from "./decide-verb";
export { experimentRatesAnswer } from "./experiment-rates";
export { labelRowsOf, verdictRowsOf } from "./export-rows";
export { goldenCheckOf, goldenVerb } from "./golden";
export { pairAnswersOf, pairRowsOf } from "./pair-answers";

/** A sample's texts as the comparison's judges read them, kept at its draw (GUI-2); none for a draw from before. */
export const readTextsOf = (
	setup: { readTexts?: { sample: string; readings: string[]; text: string }[] },
	sample: string,
): { readings: string[]; text: string }[] =>
	(setup.readTexts ?? [])
		.filter((each) => each.sample === sample)
		.map(({ readings, text }) => ({ readings, text }));

/** What the rubric step reads of compare/ (SH-1): a programmatic criterion's check, wrong how, in this project. */
export const rubricChecks = {
	faultOf: (recordsFolder: string, check: string): string | undefined =>
		rubricCheckFault(recordsFolder, check, selfCommand()),
};

/** How many of the newest comparisons the instance's watch reads. */
const WATCHED_COMPARISONS = 20;

export const Compare = {
	/** A comparison as it stands, its answers as last read in (the watch reads them): no judge file read here. */
	stateOf: (records: Records, n: number) => {
		const record = records.comparisons.get(n);
		return record ? comparisonState(records, record) : undefined;
	},
	/**
	 * One tick of the instance's judge watch: the answers judges wrote since, recorded for every recent comparison whose
	 * files are not all in, so the page fills in as they finish. Returns the comparisons that gained answers.
	 */
	readJudgesNow: (records: Records): number[] =>
		records.comparisons
			.newest(WATCHED_COMPARISONS)
			.filter((record) => record.setup.files?.length)
			.filter(
				(record) => filesWaiting(comparisonState(records, record)).length > 0,
			)
			.flatMap((record) => (judgesRead(records, record) ? [record.n] : [])),
};
