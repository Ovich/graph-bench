// cases (node-replay §3): a case is one recorded node input (node-replay#D4): the state before the node, the node it is
// written as, the run's configurable and start. Hides the checkpoints, tasks and calls it is read from.
// Never imports replay/.
import type { CaseRecord, ExperimentRecord, Records } from "../records";

export { callsOfTask, casesOfRun, parentTaskOf } from "./case-extraction";
export { showCaseAnswer } from "./case-show";
export { casesFromRunsVerb } from "./cases-from-runs";

/** The recorded run a case comes from: cases of one run are not independent, a verdict counts them once. */
const runOf = ({ graph, sourceRun }: CaseRecord): string =>
	`${graph}/${sourceRun}`;

/** The recorded input a case is, whatever its tag: the same step of the same run. */
const inputOf = (found: CaseRecord): string =>
	`${runOf(found)}/${found.taskId}`;

export const Cases = {
	runOf,
	inputOf,
	/** How many cases, and from how many recorded runs. */
	countedOf: (cases: readonly CaseRecord[]) => ({
		count: cases.length,
		runs: new Set(cases.map(runOf)).size,
	}),
	named: (records: Records, name: string): CaseRecord | undefined =>
		records.cases.get(name),
	tagged: (records: Records, tag: string): CaseRecord[] =>
		records.cases.list(tag),
	/**
	 * The experiment that holds a tag's cases back as its test cases, ended or not: only `confirm` replays them. The newest
	 * one that uses the tag says: cases it tunes on are no test cases any more.
	 */
	heldBackBy: (records: Records, tag: string): ExperimentRecord | undefined => {
		const newest = records.experiments
			.list()
			.find(({ setup: { cases } }) =>
				[cases?.tuning, cases?.test].includes(tag),
			);
		return newest?.setup.cases?.test === tag ? newest : undefined;
	},
};
