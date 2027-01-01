// experiment (the evaluations design): one file, the person's goal and the agent's questions; its cases listed, each filled
// by a run; the original and each version replayed, judged blind, its verdict. It never waits for the person, and tells the
// truth instead of forbidding. compare/ judges what it hands it; lab/ never imports it (node-replay#D8).
import { Records, versionNumbersOf } from "../records";
import { purgeExperiment } from "./purge-experiment";
import { ExperimentReading } from "./reading";
import {
	experimentOfVersion,
	ownPrefix,
	stateOf,
} from "./reading/experiment-state";
import { casesUsed } from "./reading/waves";
import { leftBehind } from "./stopping";
import { Work } from "./work";

export { caseVerb } from "./case-verb";
export { finishVerbOf } from "./finish-verb";
export { judgeVerbOf, PANEL_STOPPED } from "./judge-verb";
export {
	ONLY_THE_PANEL,
	PANEL_DONE,
	PANEL_NEXT,
	panelAnswer,
	panelUp,
} from "./judging-panel";
export {
	endPanel,
	nextRequestText,
	PANEL_PLACE_KEY,
	PANEL_VERB,
	saidDone,
	servePanel,
	toldPanel,
} from "./panel-process";
export { type ExperimentShown, Overview } from "./reading";
export { withSentOfPair } from "./sent-changes";
export { isExperimentAddress, showExperiment } from "./show-verb";
export { startVerb } from "./start-verb";
export { tryVerbOf } from "./try-verb";
export { inOwnNumbers, thrownInOwnNumbers } from "./version-numbers";
export { inItsExperiment, linesNamed } from "./which-experiment";

export const Experiment = {
	...ExperimentReading,
	stateOf,
	/** The prefix of every replay id under experiment `n`, `exp:<n>/`. */
	ownPrefix,
	/** The experiment a version is read in: the running one, else the newest that holds it. */
	ofVersion: experimentOfVersion,
	/** Those of the running experiment left for another version before they were kept apart: once, as the instance starts. */
	leftBehind: (records: Records): void => {
		const running = records.experiments.running();
		// one whose setup holds nothing yet has none, and the bench starts whatever it holds
		if (running?.setup.versions?.length) leftBehind(records, running);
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
};
