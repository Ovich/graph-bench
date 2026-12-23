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
import { judgesFor, judgmentsFor } from "./comparison-draw";
import {
	askedOf,
	comparisonFor,
	newestOf,
	reaskOf,
	scriptsOf,
	standingOf,
} from "./comparison-for";
import {
	comparisonState,
	filesWaiting,
	judgesRead,
	spreadText,
} from "./comparison-state";
import {
	formerJudgesHomeOf,
	isByJudge,
	judgesFolderOf,
	judgesHomeOf,
} from "./judge-files";
import {
	filesToJudge,
	handOut,
	isGivenUp,
	isOut,
	waitingFiles,
} from "./judging";
import { givesOn, readSizeText } from "./question-tries";
import { roundStopOf } from "./round-stop";
import {
	nodeOutputText,
	readerError,
	readerFileOf,
	samplesRead,
} from "./sample-reading";
import {
	CONVERSATIONS_SPLIT,
	confirmationsLeftOf,
	doubtOf,
	fewText,
	heldBackForLook,
	isHeldBackSpent,
	settlesText,
	smallestChangeOf,
	smallestChangeText,
} from "./settles";
import { looksBefore, verdictBarOf } from "./verdict-bar";
import { verdictsOf } from "./verdicts";

export {
	type CalibratedExperiment,
	calibrationActed,
	calibrationView,
	judgesOf,
	labelledOtherwise,
	offerPairs,
} from "./calibration";
export { caseSummariesOf } from "./case-summaries";
export { shareOf } from "./checks";
export type { CaseSet, JudgedExperiment } from "./comparison-for";
export { isComparisonAddress, showComparisonAnswer } from "./comparison-show";
export { type Confirmation, confirmationOf } from "./confirmation";
export {
	type FutilityBar,
	type FutilityStop,
	futilityBarOf,
	futilityStopOf,
	type GradesHeld,
	type PairsHeld,
	type QuestionHeld,
} from "./futility";
export type { HandedOut } from "./judging";
export { ordersOf, pairAnswersOf, pairRowsOf } from "./pair-answers";
export type { WorkedConversation } from "./round-stop";
export { caseStoreView, storeViewLines, storeViewOf } from "./store-view";

/** A sample's texts as the comparison's judges read them, kept at its draw. */
export const readTextsOf = (
	{ readTexts }: Pick<ComparisonRecord["setup"], "readTexts">,
	sample: string,
): { readings: string[]; text: string }[] =>
	readTexts
		.filter((each) => each.sample === sample)
		.map(({ readings, text }) => ({ readings, text }));

/** How many of the newest comparisons the instance's watch reads. */
const WATCHED_COMPARISONS = 20;

export const Compare = {
	/** Whether a version's round stops after the wave a comparison of it was drawn on (sequential-testing §2.5). */
	roundStop: roundStopOf,
	/** Two versions compared on the samples there are now: the comparison that stands, or one drawn. */
	drawn: (
		context: { records: Records },
		experiment: Parameters<typeof askedOf>[1],
		of: Parameters<typeof askedOf>[2],
	): ComparisonRecord =>
		comparisonFor(context, askedOf(context, experiment, of)),
	/**
	 * T49, T55: the judges' answers of the comparison of the two that drawing it now does not count, asked again: all of one
	 * drawn before whole reads, else those on a question asked or read otherwise now (another reader, the default reading).
	 * By question asked now, with the question as it was asked then; one asked no more is not asked again (V5-5). `asked`:
	 * those a draw now hands out again, `of` all it holds; the others take identical hand-outs' answers (T143).
	 */
	notCountedNow: (
		context: { records: Records },
		experiment: Parameters<typeof askedOf>[1],
		of: Parameters<typeof askedOf>[2],
	): {
		was: RubricCriterion;
		now: RubricCriterion;
		asked: number;
		of: number;
	}[] => {
		const asked = askedOf(context, experiment, of);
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
		experiment: Parameters<typeof askedOf>[1],
		of: Parameters<typeof askedOf>[2],
	): ComparisonRecord | undefined =>
		standingOf(context, askedOf(context, experiment, of)),
	/** The bar a comparison drawn now on these cases would have, and how many conversations there are for it. */
	evidenceFor: (
		{ records }: { records: Records },
		experiment: Parameters<typeof askedOf>[1],
		of: Parameters<typeof askedOf>[2],
	) => {
		const names =
			(of.set === "test" ? experiment.cases.test : experiment.cases.tuning) ??
			[];
		const bar = verdictBarOf(
			records,
			{ ...askedOf({ records }, experiment, of), cases: names },
			0,
		);
		const { threads } = Cases.countedOf(Cases.named(records, names));
		return { ...bar, conversations: threads };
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
	isGivenUp,
	isOut,
	/** Where this project's judge files are: the folder an agent must be allowed to read and write. */
	judgesFolder: judgesHomeOf,
	/** Where they stood before T96 #11, kept for what was judged there. */
	formerJudgesFolder: formerJudgesHomeOf,
	/** One comparison's hand-outs and answers. */
	comparisonFolder: judgesFolderOf,
	settlesText,
	/** T14: the smallest change these cases can read, in the score unit. */
	smallestChangeText,
	judgesFor,
	judgmentsFor,
	confirmationsLeftOf,
	/** The experiment of each look taken at these cases held back, by any experiment's finish. */
	looksTakenBy: (records: Records, cases: readonly string[]): number[] =>
		looksBefore(records, { cases }).map(({ setup }) => setup.experiment),
	heldBackForLook,
	isHeldBackSpent,
	/** T14: the smallest change so many cases can read, in the score unit. */
	smallestChangeOf,
	fewText,
	conversationsSplit: CONVERSATIONS_SPLIT,
	doubtOf,
	/** T14: the original's own spread on a question, in words. */
	spreadText,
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
	/** A step's output as a judge reads it without a reader: its last AI message's text, else the output as text. */
	nodeOutputText,
	/** A sample as a judge of these steps reads it, through the reader an experiment names for them, when it names one. */
	asRead: (
		records: Records,
		sample: SampleRecord,
		steps: string[],
		through?: { experiment: number; reader: string },
	): string => {
		const read = samplesRead([sample], steps, {
			...scriptsOf(records, through?.experiment ?? 0),
			...(through ? { name: through.reader } : {}),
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
			.filter((record) => record.setup.files.length)
			.filter(
				(record) => filesWaiting(comparisonState(records, record)).length > 0,
			)
			.flatMap((record) => (judgesRead(records, record) ? [record.n] : [])),
};
