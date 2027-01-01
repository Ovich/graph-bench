// What is read of the experiments, whoever asks (page-apart, 3c): where each stands, its versions and their replays, from
// the records alone. What starts, sends, asks the judges and stops is the machinery's (`experiment/`), which reads by these
// too.
import type {
	ComparisonState,
	ExperimentLine,
	ExperimentSetup,
	ExperimentState,
} from "@graph-bench/contracts";
import { CompareReading } from "../../compare/reading";
import { type RecordsReader, withStopped } from "../../records/reader";
import { casesSoFar } from "./cases-listed";
import { untriedOf } from "./cases-tried";
import { calibratedOf, stateOf } from "./experiment-state";
import { isFirstAsked } from "./first-asked";
import { itselfReadOf } from "./original-alone";
import { originalAnswersOf, originalReplaysOf } from "./original-replays";
import { Overview } from "./overview";
import { pairsSince, replaysOf } from "./replay-pairs";
import { asListed } from "./waves";

export { type ExperimentShown, Overview } from "./overview";
export { WorkNow } from "./work-now";

export const ExperimentReading = {
	/** Every one as its list draws it, newest first (page-apart#D5). */
	listed: Overview.listed,
	/** The experiment files drafted, not started; undefined with none. */
	setups(records: RecordsReader): ExperimentSetup[] | undefined {
		const setups = Overview.setupsOf(records);
		return setups.length ? setups : undefined;
	},
	/** How many lines the list has, experiments and setups alike, counted without reading them: the rail's count. */
	lineCount: Overview.lineCount,
	/** One, whole: what the page and `show` say; none when it is gone. */
	shown: Overview.shown,
	/** What `listed`, or `shown`, is about to read, a piece at a time: awaited before either (page-apart#D6). */
	readAhead: Overview.readAhead,
	/** The same for what is opened in one: its comparisons. */
	readComparisonsAhead: Overview.readComparisonsAhead,
	/** Moves with what they say: the records, what each line does, a minute more of it. */
	markOf: Overview.markOf,
	/** Every one as the index lists it, beside its project's budget. */
	lines: (records: RecordsReader): ExperimentLine[] =>
		Overview.experimentsOf(records).map(Overview.lineOf),
	/** Experiment `n` as it stands, ended too; undefined when there is none. */
	numbered(records: RecordsReader, n: number): ExperimentState | undefined {
		const record = records.experiments.get(n);
		return record ? stateOf(records, record) : undefined;
	},
	/** An experiment as its labels are read: its questions. */
	calibrated: calibratedOf,
	/** A question as it was first asked, under a name of its own beside the one in force. */
	isFirstAsked,
	/** The original against itself: how far chance alone moves it; none before it was judged so. */
	itself(records: RecordsReader, n: number): ComparisonState | undefined {
		const record = records.experiments.get(n);
		const judged = record && itselfReadOf(records, record);
		return judged && CompareReading.stateOf(records, judged.n);
	},
	/** A version's replays beside those of what it is judged against, case by case, those to come too, before any judge; the original's alone. */
	replaysOf,
	/** The original's, two and two against each other. */
	originalReplaysOf,
	/** What the original answered alone, by question. */
	originalAnswersOf,
	/** Every case of an experiment's list with a run, asked for by a line or not, in the list's order. */
	casesSoFar(records: RecordsReader, n: number) {
		const record = records.experiments.get(n);
		return record ? casesSoFar(records, record) : [];
	},
	/** Those a version was not tried on, with what the original has on each. */
	untriedOf(records: RecordsReader, n: number, version: string) {
		const record = records.experiments.get(n);
		return record ? untriedOf(records, withStopped(record), version) : [];
	},
	/** Those asked since its newest comparison was drawn, a later wave under way. */
	pairsSince,
	/** These cases in the order the experiment lists them. */
	casesAsListed(
		records: RecordsReader,
		n: number,
		names: readonly string[],
	): string[] {
		const record = records.experiments.get(n);
		return record ? asListed(record.setup, names) : [...names];
	},
};
