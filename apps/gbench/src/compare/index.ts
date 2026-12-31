// compare (node-replay §3 compare): two versions of an experiment judged blind on the replays it holds, question by
// question, by judges that wrote neither, by programs, and by both. Hides the pairs, the judges' files and answers, readers
// and checks, the statistics. It is handed the experiment; it never imports experiment/.
import type { RubricCriterion } from "@graph-bench/contracts";
import { Cases } from "../cases";
import { selfCommand } from "../lib/self-command";
import {
	type ComparisonRecord,
	type Records,
	type SampleRecord,
	type ScriptPlaces,
	scriptMarkOf,
} from "../records";
import { checkFileOf, readsReferences, rubricCheckFault } from "./checks";
import {
	askedOf,
	comparisonFor,
	type JudgedExperiment,
	namesOn,
	newestOf,
	reaskOf,
	type Sides,
	standingOf,
} from "./comparison-for";
import { handBack, handOut } from "./handing-out";
import {
	formerJudgesHomeOf,
	judgesFolderOf,
	judgesHomeOf,
} from "./judge-files";
import { judgesRead } from "./judges-read";
import {
	comparisonsToJudge,
	filesToJudge,
	filesToJudgeByVersion,
	readAnswersIn,
	waitingFiles,
} from "./judging";
import { givesOn, readSizeText } from "./question-tries";
import { CompareReading } from "./reading";
import { scriptsOf } from "./reading/experiment-scripts";
import { isByJudge } from "./reading/judges-answers";
import {
	readerError,
	readerFileOf,
	samplesRead,
} from "./reading/sample-reading";
import { verdictBarOf } from "./reading/verdict-bar";

export { calibrationActed, offerPairs } from "./calibration-draw";
export type { JudgedExperiment, Sides } from "./comparison-for";
export { isComparisonAddress, showComparisonAnswer } from "./comparison-show";
export {
	type AnsweredBy,
	aloneRowsOf,
	answeredBy,
	answersByPair,
	type CalibratedExperiment,
	type Confirmation,
	calibrationView,
	caseStoreView,
	caseSummariesOf,
	confirmationOf,
	type HandedOut,
	judgedTakenOut,
	judgesOf,
	labelledOtherwise,
	ordersOf,
	pairAnswersOf,
	pairNamesOf,
	pairRowsOf,
	readableReplayOf,
	readTextsOf,
	shareOf,
	storeViewLines,
	storeViewOf,
} from "./reading";

/** How many of the newest comparisons the instance's watch reads. */
const WATCHED_COMPARISONS = 20;

/** Those of them whose files are not all in. */
const comparisonsWatched = (records: Records): ComparisonRecord[] =>
	records.comparisons
		.newest(WATCHED_COMPARISONS)
		.filter((record) => CompareReading.waitingFiles(records, record).length);

export const Compare = {
	...CompareReading,
	/** Two versions compared on the samples there are now: the comparison that stands, or one drawn. */
	drawn: (
		context: { records: Records },
		experiment: JudgedExperiment,
		of: Sides,
	): ComparisonRecord => comparisonFor(context, askedOf(experiment, of)),
	/**
	 * T49, T55: the judges' answers of the comparison of the two that drawing it now does not count, asked again: all of one
	 * drawn before whole reads, else those on a question asked or read otherwise now (another reader, the default reading).
	 * By question asked now, with the question as it was asked then; one asked no more is not asked again (V5-5). `asked`:
	 * those a draw now hands out again, `of` all it holds, and the `replays` they are on; the others take identical hand-outs' answers (T143).
	 */
	notCountedNow: (
		context: { records: Records },
		experiment: JudgedExperiment,
		of: Sides,
	): {
		was: RubricCriterion;
		now: RubricCriterion;
		asked: number;
		of: number;
		replays: ReturnType<typeof reaskOf>["replays"];
	}[] => {
		const asked = askedOf(experiment, of);
		const newest = newestOf(context.records, asked);
		if (!newest) return [];
		const { criteria, wholeReads } = newest.setup;
		const judgments = context.records.comparisons
			.judgements(newest.n)
			.filter(isByJudge);
		return criteria.flatMap((was) => {
			const now = experiment.criteria.find(({ name }) => name === was.name);
			if (!now) return [];
			const asNow =
				wholeReads === true &&
				Bun.deepEquals(JSON.parse(JSON.stringify(now)), was);
			const count = asNow
				? 0
				: judgments.filter(({ reading }) => reading === was.name).length;
			return count ? [{ was, now, ...reaskOf(context, asked, now) }] : [];
		});
	},
	/** The comparison of the two that stands, on the samples there are: no judge is asked of it again. */
	standing: (
		context: { records: Records },
		experiment: JudgedExperiment,
		of: Sides,
	): ComparisonRecord | undefined =>
		standingOf(context, askedOf(experiment, of)),
	/** The cases two versions are compared on. */
	casesOf: namesOn,
	/** The bar a comparison drawn now on these cases would have, and how many conversations there are for it. */
	evidenceFor: (
		{ records }: { records: Records },
		experiment: JudgedExperiment,
		of: Sides,
	) => {
		const names = namesOn(experiment, of);
		const bar = verdictBarOf(
			records,
			{ ...askedOf(experiment, of), cases: names },
			0,
		);
		const { threads } = Cases.countedOf(
			Cases.named(records, experiment.n, names),
		);
		return { ...bar, conversations: threads };
	},
	waitingFiles,
	comparisonsToJudge,
	filesToJudge,
	filesToJudgeByVersion,
	handBack,
	handOut,
	/** Where this project's judge files are: the folder an agent must be allowed to read and write. */
	judgesFolder: judgesHomeOf,
	/** Where they stood before T96 #11, kept for what was judged there. */
	formerJudgesFolder: formerJudgesHomeOf,
	/** One comparison's hand-outs and answers. */
	comparisonFolder: judgesFolderOf,
	/** What is wrong with a check or a reader a file names, run on nothing. */
	checkFault: (places: ScriptPlaces, check: string): string | undefined =>
		rubricCheckFault(places, check, selfCommand()),
	readerFault: (places: ScriptPlaces, reader: string): string | undefined =>
		readerError(places, reader, selfCommand()),
	/** A question with its program's mark, when a file of the project's answers it. */
	withProgram: (
		places: ScriptPlaces,
		question: RubricCriterion,
	): RubricCriterion => {
		const { check, reader } = question;
		const file = check
			? checkFileOf(places, check)
			: reader && readerFileOf(places, reader);
		const program = file ? scriptMarkOf(file) : undefined;
		return program ? { ...question, program } : question;
	},
	givesOn: (
		places: ScriptPlaces,
		question: RubricCriterion,
		samples: readonly SampleRecord[],
		references?: Record<string, unknown>,
	) =>
		givesOn(question, samples, {
			...places,
			self: selfCommand(),
			...(references ? { references } : {}),
		}),
	/** T49: the size of an output as its judges would read it, warned over what a judge reads whole. */
	readSizeText: (
		places: ScriptPlaces,
		question: RubricCriterion,
		samples: readonly SampleRecord[],
	) => readSizeText(question, samples, { ...places, self: selfCommand() }),
	readsReferences,
	/**
	 * Samples as a judge of these steps reads them, by id, through the reader an experiment names for them, when it names
	 * one: its program runs once for all.
	 */
	asRead: (
		records: Records,
		samples: readonly SampleRecord[],
		steps: string[],
		through?: { experiment: number; reader: string },
	): Map<string, string> =>
		new Map(
			[
				...samplesRead(samples, steps, {
					...scriptsOf(records, through?.experiment ?? 0),
					...(through ? { name: through.reader } : {}),
				}),
			].map(([id, read]) => [
				id,
				typeof read === "string" ? read : `(${read.leftOut})`,
			]),
		),
	readAnswersIn,
	/** Whether a recent comparison waits for a judge's answers: worked out again only once the experiments' rows moved. */
	isJudgeFileWaiting: (records: Records): boolean =>
		records.keptUntilChanged(
			"a judge file waits",
			() => comparisonsWatched(records).length > 0,
			"experiments",
		),
	/**
	 * One tick of the instance's judge watch: the answers judges wrote since, recorded for every recent comparison whose
	 * files are not all in, so the page fills in as they finish. Returns the comparisons that gained answers.
	 */
	readJudgesNow: (records: Records): number[] =>
		comparisonsWatched(records).flatMap((record) =>
			judgesRead(records, record) ? [record.n] : [],
		),
};
