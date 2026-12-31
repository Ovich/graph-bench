// experiment (the evaluations design): one file, the person's goal and the agent's questions; its cases listed, each filled
// by a run; the original and each version replayed, judged blind, its verdict. It never waits for the person, and tells the
// truth instead of forbidding. compare/ judges what it hands it; lab/ never imports it (node-replay#D8).
import type { ComparisonState, ExperimentState } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { Records, versionNumbersOf, withStopped } from "../records";
import { casesSoFar } from "./cases-listed";
import { untriedOf } from "./cases-tried";
import { experimentOfVersion, ownPrefix, stateOf } from "./experiment-state";
import { isFirstAsked } from "./first-asked";
import { calibratedOf } from "./labels";
import { itselfReadOf } from "./original-alone";
import { originalAnswersOf, originalReplaysOf } from "./original-replays";
import { purgeExperiment } from "./purge-experiment";
import { pairsSince, replaysOf } from "./replay-pairs";
import { leftBehind } from "./stopping";
import { asListed, casesUsed } from "./waves";
import { Work } from "./work";

export { caseVerb } from "./case-verb";
export { finishVerbOf } from "./finish-verb";
export { judgeVerbOf, PANEL_STOPPED, PANEL_WAITING } from "./judge-verb";
export {
	ONLY_THE_PANEL,
	PANEL_DONE,
	PANEL_NEXT,
	panelAnswer,
	panelUp,
} from "./judging-panel";
export { type ExperimentShown, Overview } from "./overview";
export {
	endPanel,
	nextRequestText,
	PANEL_PLACE_KEY,
	PANEL_VERB,
	saidDone,
	servePanel,
	toldPanel,
} from "./panel-process";
export { withSentOfPair } from "./sent-changes";
export { isExperimentAddress, showExperiment } from "./show-verb";
export { startVerb } from "./start-verb";
export { tryVerbOf } from "./try-verb";
export { inOwnNumbers, thrownInOwnNumbers } from "./version-numbers";
export { inItsExperiment, linesNamed } from "./which-experiment";

export const Experiment = {
	stateOf,
	/** The prefix of every replay id under experiment `n`, `exp:<n>/`. */
	ownPrefix,
	/** An experiment as its labels are read: its questions. */
	calibrated: calibratedOf,
	/** A question as it was first asked, under a name of its own beside the one in force. */
	isFirstAsked,
	/** The experiment a version is read in: the running one, else the newest that holds it. */
	ofVersion: experimentOfVersion,
	/** The original against itself: how far chance alone moves it; none before it was judged so. */
	itself: (records: Records, n: number): ComparisonState | undefined => {
		const record = records.experiments.get(n);
		const judged = record && itselfReadOf(records, record);
		return judged && Compare.stateOf(records, judged.n);
	},
	/** A version's replays beside those of what it is judged against, case by case, those to come too, before any judge; the original's alone. */
	replaysOf,
	/** The original's, two and two against each other. */
	originalReplaysOf,
	/** What the original answered alone, by question. */
	originalAnswersOf,
	/** Every case of an experiment's list with a run, asked for by a line or not, in the list's order. */
	casesSoFar: (records: Records, n: number) => {
		const record = records.experiments.get(n);
		return record ? casesSoFar(records, record) : [];
	},
	/** Those a version was not tried on, with what the original has on each. */
	/** Those of the running experiment left for another version before they were kept apart: once, as the instance starts. */
	leftBehind: (records: Records): void => {
		const running = records.experiments.running();
		// one whose setup holds nothing yet has none, and the bench starts whatever it holds
		if (running?.setup.versions?.length) leftBehind(records, running);
	},
	untriedOf: (records: Records, n: number, version: string) => {
		const record = records.experiments.get(n);
		return record ? untriedOf(records, withStopped(record), version) : [];
	},
	/** Those asked since its newest comparison was drawn, a later wave under way. */
	pairsSince,
	/** These cases in the order the experiment lists them. */
	casesAsListed: (
		records: Records,
		n: number,
		names: readonly string[],
	): string[] => {
		const record = records.experiments.get(n);
		return record ? asListed(record.setup, names) : [...names];
	},
	casesUsed: (records: Records, n: number): string[] => {
		const record = records.experiments.get(n);
		return record ? casesUsed(record.setup) : [];
	},
	/** Experiment `n`'s own numbering of its versions (T16): as it shows them, and as they are kept. */
	versionNumbers: (records: Records, n: number) =>
		versionNumbersOf(records, records.experiments.get(n)),
	/** A line is at work on the running experiment: its version servers up (D5-1). */
	isAtWork: (records: Records): boolean =>
		Records.inEveryPlace(records).some(Work.isUnderway),
	/** `purge exp:<n>`: the experiment, its own rows and files (T59b). */
	purge: purgeExperiment,
	/** Experiment `n` as it stands, ended too; undefined when there is none. */
	numbered(records: Records, n: number): ExperimentState | undefined {
		const record = records.experiments.get(n);
		return record ? stateOf(records, record) : undefined;
	},
};
