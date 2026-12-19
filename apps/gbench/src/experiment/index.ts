// experiment (the evaluations design): one file, the person's goal and the agent's questions; its conversations split and
// kept; the original and each version replayed, judged blind, its verdict. It never waits for the person, and tells the
// truth instead of forbidding. compare/ judges what it hands it; lab/ never imports it (node-replay#D8).
import type { ExperimentState } from "@graph-bench/contracts";
import type { ComparisonRecord, Records } from "../records";
import { stateOf } from "./experiment-state";

import { calibratedOf } from "./labels";

export { finishVerbOf } from "./finish-verb";
export { judgeVerbOf } from "./judge-verb";
export { isExperimentAddress, showExperiment } from "./show-verb";
export { startVerbOf } from "./start-verb";
export { tryVerbOf } from "./try-verb";
export { whyVerb } from "./why-verb";

export const Experiment = {
	stateOf,
	/** An experiment as its labels are read: its questions and the cases nobody is asked. */
	calibrated: calibratedOf,
	/** A version's newest comparison with the original under the questions in force: what its result is. */
	againstOriginal(
		records: Records,
		{ n, versions, rubrics }: ExperimentState,
		version: string,
	): ComparisonRecord | undefined {
		const original = versions?.find((each) => each.original)?.name;
		return records.comparisons
			.of(n)
			.findLast(
				({ setup }) =>
					setup.a === original &&
					setup.b === version &&
					!setup.set &&
					(setup.rubric ?? 1) === (rubrics.length || 1),
			);
	},
	/** Experiment `n` as it stands, ended too; undefined when there is none. */
	numbered(records: Records, n: number): ExperimentState | undefined {
		const record = records.experiments.get(n);
		return record ? stateOf(records, record) : undefined;
	},
};
