// compare (node-replay §3 compare): two versions of an experiment judged blind on the replays it holds, question by
// question, by judges that wrote neither, by programs, and by both. Hides the pairs, the judges' files and answers, readers
// and checks, the statistics. It is handed the experiment; it never imports experiment/.
import { CONFIDENCE, type RubricCriterion } from "@graph-bench/contracts";
import { Cases } from "../cases";
import { selfCommand } from "../lib/self-command";
import type { ComparisonRecord, Records, SampleRecord } from "../records";
import { checkError, readsReferences, rubricCheckFault } from "./checks";
import { askedOf, comparisonFor } from "./comparison-for";
import { comparisonState, filesWaiting, judgesRead } from "./comparison-state";
import { judgesHomeOf } from "./judge-files";
import { filesToJudge, handOut, waitingFiles } from "./judging";
import { givesOn } from "./question-tries";
import { readerError, readerProbeFault, samplesRead } from "./sample-reading";
import { doubtOf, settlesText } from "./settles";
import { verdictBarOf } from "./verdict-bar";
import { verdictsOf } from "./verdicts";

export {
	type CalibratedExperiment,
	calibrationActed,
	calibrationView,
	judgesOf,
	labelledOtherwise,
	offerPairs,
} from "./calibration";
export { caseSummariesOf, readingTalliesOf } from "./case-summaries";
export { shareOf } from "./checks";
export type { CaseSet, JudgedExperiment } from "./comparison-for";
export { isComparisonAddress, showComparisonAnswer } from "./comparison-show";
export { type Confirmation, confirmationOf } from "./confirmation";
export type { HandedOut } from "./judging";
export { pairAnswersOf, pairRowsOf } from "./pair-answers";

/** A sample's texts as the comparison's judges read them, kept at its draw (GUI-2); none for a draw from before. */
export const readTextsOf = (
	setup: { readTexts?: { sample: string; readings: string[]; text: string }[] },
	sample: string,
): { readings: string[]; text: string }[] =>
	(setup.readTexts ?? [])
		.filter((each) => each.sample === sample)
		.map(({ readings, text }) => ({ readings, text }));

/** How many of the newest comparisons the instance's watch reads. */
const WATCHED_COMPARISONS = 20;

export const Compare = {
	/** Two versions compared on the samples there are now: the comparison that stands, or one drawn. */
	drawn: (
		context: { records: Records },
		experiment: Parameters<typeof askedOf>[1],
		of: Parameters<typeof askedOf>[2],
	): ComparisonRecord =>
		comparisonFor(context, askedOf(context, experiment, of)),
	/** How sure a comparison on these cases would have to be now, and how many conversations there are for it. */
	evidenceFor: (
		{ records }: { records: Records },
		experiment: Parameters<typeof askedOf>[1],
		of: Parameters<typeof askedOf>[2],
	) => {
		const names =
			(of.set === "test" ? experiment.cases.test : experiment.cases.tuning) ??
			[];
		const { confidence = CONFIDENCE, least = 0 } = verdictBarOf(
			records,
			{ ...askedOf({ records }, experiment, of), cases: names },
			0,
		);
		const { threads } = Cases.countedOf(Cases.inSet(records, names));
		return { confidence, least, conversations: threads };
	},
	/** A comparison's answers read on some of its pairs alone. */
	readOn: (
		records: Records,
		{ n, setup }: ComparisonRecord,
		pairs: ComparisonRecord["setup"]["pairs"],
	) => verdictsOf({ ...setup, pairs }, records.comparisons.judgements(n)),
	waitingFiles,
	filesToJudge,
	handOut,
	/** Where this project's judge files are: the folder an agent must be allowed to read and write. */
	judgesFolder: judgesHomeOf,
	settlesText,
	doubtOf,
	/** What is wrong with a check the file names, run on nothing; with a reader. */
	checkFault: (recordsFolder: string, check: string): string | undefined =>
		checkError(recordsFolder, check) ??
		rubricCheckFault(recordsFolder, check, selfCommand()),
	/** What is wrong with a reader the file names, run on nothing. */
	readerFault: (recordsFolder: string, reader: string): string | undefined =>
		readerError(recordsFolder, reader) ??
		readerProbeFault(recordsFolder, reader, selfCommand()),
	givesOn: (
		{ project }: Pick<Records, "project">,
		question: RubricCriterion,
		samples: readonly SampleRecord[],
		references?: Record<string, unknown>,
	) =>
		givesOn(question, samples, {
			recordsFolder: project.recordsFolder,
			self: selfCommand(),
			...(references ? { references } : {}),
		}),
	readsReferences,
	/** A sample as a judge of these steps reads it, through the project's reader when one is named. */
	asRead: (
		{ project }: Records,
		sample: SampleRecord,
		steps: string[],
		reader?: string,
	): string => {
		const read = samplesRead([sample], steps, {
			recordsFolder: project.recordsFolder,
			self: selfCommand(),
			...(reader ? { name: reader } : {}),
		}).get(sample.id);
		return typeof read === "string" ? read : `(${read?.leftOut})`;
	},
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
