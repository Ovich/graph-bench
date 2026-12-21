// experiment (the evaluations design): one file, the person's goal and the agent's questions; its conversations split and
// kept; the original and each version replayed, judged blind, its verdict. It never waits for the person, and tells the
// truth instead of forbidding. compare/ judges what it hands it; lab/ never imports it (node-replay#D8).
import type { ExperimentState } from "@graph-bench/contracts";
import type { Records } from "../records";
import { experimentOfVersion, stateOf } from "./experiment-state";
import { isFirstAsked } from "./first-asked";
import { calibratedOf } from "./labels";
import { casesAsRecorded, replaysOf } from "./replay-pairs";

export { finishVerbOf } from "./finish-verb";
export { judgeVerbOf } from "./judge-verb";
export { Overview } from "./overview";
export { setAsideVerb } from "./set-aside";
export { isExperimentAddress, showExperiment } from "./show-verb";
export { startVerbOf } from "./start-verb";
export { tryVerbOf } from "./try-verb";
export { whyVerb } from "./why-verb";

export const Experiment = {
	stateOf,
	/** An experiment as its labels are read: its questions and the cases nobody is asked. */
	calibrated: calibratedOf,
	/** A question as it was first asked, under a name of its own beside the one in force. */
	isFirstAsked,
	/** The experiment a version is read in: the running one, else the newest that holds it. */
	ofVersion: experimentOfVersion,
	/** A version's replays beside the original's, case by case, those to come too, before any judge. */
	replaysOf,
	casesAsRecorded: (records: Records, n: number): string[] => {
		const record = records.experiments.get(n);
		return record ? casesAsRecorded(record) : [];
	},
	/** Experiment `n` as it stands, ended too; undefined when there is none. */
	numbered(records: Records, n: number): ExperimentState | undefined {
		const record = records.experiments.get(n);
		return record ? stateOf(records, record) : undefined;
	},
};
