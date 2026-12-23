// experiment (the evaluations design): one file, the person's goal and the agent's questions; its conversations split and
// kept; the original and each version replayed, judged blind, its verdict. It never waits for the person, and tells the
// truth instead of forbidding. compare/ judges what it hands it; lab/ never imports it (node-replay#D8).
import type { ExperimentState } from "@graph-bench/contracts";
import { type Records, versionNumbersOf } from "../records";
import { experimentOfVersion, ownPrefix, stateOf } from "./experiment-state";
import { isFirstAsked } from "./first-asked";
import { calibratedOf } from "./labels";
import { purgeExperiment } from "./purge-experiment";
import { casesAsRecorded, pairsSince, replaysOf } from "./replay-pairs";
import { Work } from "./work";

export { finishVerbOf } from "./finish-verb";
export { Halts } from "./halts";
export { judgeVerbOf } from "./judge-verb";
export { Overview } from "./overview";
export { setAsideVerb } from "./set-aside";
export { isExperimentAddress, showExperiment } from "./show-verb";
export { startVerbOf } from "./start-verb";
export { tryVerbOf } from "./try-verb";
export {
	bareVersionMissOf,
	inOwnNumbers,
	numberedCommitOf,
} from "./version-numbers";
export { whyVerb } from "./why-verb";

export const Experiment = {
	stateOf,
	/** The prefix of every replay id under experiment `n`, `exp:<n>/`. */
	ownPrefix,
	/** An experiment as its labels are read: its questions and the cases nobody is asked. */
	calibrated: calibratedOf,
	/** A question as it was first asked, under a name of its own beside the one in force. */
	isFirstAsked,
	/** The experiment a version is read in: the running one, else the newest that holds it. */
	ofVersion: experimentOfVersion,
	/** A version's replays beside those of what it is judged against, case by case, those to come too, before any judge. */
	replaysOf,
	/** Those asked since its newest comparison was drawn, a later wave under way. */
	pairsSince,
	casesAsRecorded: (records: Records, n: number): string[] => {
		const record = records.experiments.get(n);
		return record ? casesAsRecorded(record) : [];
	},
	/** Experiment `n`'s own numbering of its versions (T16): as it shows them, and as they are kept. */
	versionNumbers: (records: Records, n: number) =>
		versionNumbersOf(records, records.experiments.get(n)),
	/** A line is at work on the running experiment: its version servers up (D5-1). */
	isAtWork: (records: Records): boolean => Work.isUnderway(records),
	/** `purge exp:<n>`: the experiment, its own rows and files (T59b). */
	purge: purgeExperiment,
	/** Experiment `n` as it stands, ended too; undefined when there is none. */
	numbered(records: Records, n: number): ExperimentState | undefined {
		const record = records.experiments.get(n);
		return record ? stateOf(records, record) : undefined;
	},
};
