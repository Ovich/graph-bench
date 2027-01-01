// What is read of a comparison: how it stands, its verdicts, each pair with its answers, what its judges still have to
// read, the person's labels beside the judges'. The records alone say it: the judges' own files are read in by the machinery
// (`compare/index.ts`). It is handed the experiment; it never imports experiment/.

import type { ReadText } from "@graph-bench/contracts";
import type { ComparisonRecord, RecordsReader } from "../../records/reader";
import {
	comparisonState,
	judgeFilesOf,
	verdictsRead,
} from "./comparison-state";
import { handedIn, isFree, isGivenUp, isOut } from "./judge-turns";
import {
	comparisonsToJudge,
	filesToJudge,
	filesToJudgeByVersion,
	waitingFiles,
} from "./judging";
import { pairRowsOf } from "./pair-answers";
import { judgingSumOf, judgmentsIn, replaysJudged } from "./replays-judged";
import { couldHideOf } from "./settles";
import { notOutgrown } from "./verdict-bar";
import { ownAnswersOf } from "./verdicts";

export {
	type CalibratedExperiment,
	calibrationView,
	judgesOf,
	labelledOtherwise,
} from "./calibration";
export { caseSummariesOf } from "./case-summaries";
export { shareOf } from "./check-shares";
export { type AnsweredBy, answeredBy } from "./comparison-state";
export { type Confirmation, confirmationOf } from "./confirmation";
export { pairNamesOf } from "./drawn-pairs";
export type { HandedOut } from "./judge-turns";
export { oncePerAnswers } from "./once-per-answers";
export {
	aloneRowsOf,
	answersByPair,
	answerWords,
	behindWords,
	judgedTakenOut,
	ordersOf,
	pairAnswersOf,
	pairRowsOf,
	summedOn,
} from "./pair-answers";
export { readableReplayOf } from "./readable-replay";
export { caseStoreView, storeViewLines, storeViewOf } from "./store-view";

/** A sample's texts as the comparison's judges read them, kept at its draw. */
export const readTextsOf = (
	{ readTexts }: Pick<ComparisonRecord["setup"], "readTexts">,
	sample: string,
): ReadText[] =>
	readTexts
		.filter((each) => each.sample === sample)
		.map(({ sample: _, ...read }) => read);

export const CompareReading = {
	/** A comparison's answers read on some of its pairs alone. */
	readOn: (
		records: RecordsReader,
		comparison: ComparisonRecord,
		pairs: ComparisonRecord["setup"]["pairs"],
	) => verdictsRead(records, comparison, { ...comparison.setup, pairs }),
	waitingFiles,
	comparisonsToJudge,
	filesToJudge,
	filesToJudgeByVersion,
	isFree,
	isGivenUp,
	judgeFilesOf,
	isOut,
	handedIn,
	couldHideOf,
	notOutgrown,
	replaysJudged,
	judgingSumOf,
	judgmentsIn,
	/** A comparison as it stands, its answers as last read in (the watch reads them): no judge file read here. */
	stateOf: (records: RecordsReader, n: number) => {
		const record = records.comparisons.get(n);
		return record ? comparisonState(records, record) : undefined;
	},
	/** All an experiment's readings ask of one of its comparisons worked out, and kept: one piece of a long answer. */
	readAhead: (records: RecordsReader, n: number): void => {
		const comparison = records.comparisons.get(n);
		if (!comparison?.setup.files) return;
		judgeFilesOf(records, comparison);
		pairRowsOf(records, comparison);
		replaysJudged(records, comparison);
		comparisonState(records, comparison);
	},
	/** What a version against itself answered on each question that compares no two sides. */
	ownAnswersOf: (records: RecordsReader, { n, setup }: ComparisonRecord) =>
		ownAnswersOf(setup, records.comparisons.judgements(n)),
};
