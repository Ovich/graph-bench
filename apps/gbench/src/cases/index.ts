// cases (node-replay §3, store-capture §3): a case is one input to a graph, named in an experiment's file and filled by a
// run: of a step, the state before it, the node it is written as, the run's configurable and start; of a whole graph, its
// input and its seed. Hides the checkpoints, tasks, calls and entries it is read from. Never imports replay/.
import type { CaseRecord, RecordsReader } from "../records";
import { inputOf, threadsOf } from "./threads";

export {
	type CaseRefusal,
	callsOfTask,
	casesOfRun,
	enclosingOf,
	NESTED_TASKS_NOT_KEPT,
	parentTaskOf,
} from "./case-extraction";
export {
	type CasePlace,
	casePlaceOf,
	casesRecorded,
} from "./case-places";
export { firstMessageOf, inFewWords, inputInShort } from "./first-words";
export {
	earlierRunsLeftOut,
	graphReplayLacks,
	secretShapedLine,
} from "./graph-replay-lacks";
export { CALLS_UNKEPT, type RunAsCase, runAsCase } from "./run-as-case";

export const Cases = {
	/** A whole graph's case: its seed kept, replayed as its input on a new thread, the state of the runs before it written there first (store-capture §3). */
	isWholeGraph: (found: Pick<CaseRecord, "seed">): boolean =>
		found.seed !== undefined,
	inputOf,
	threadsOf,
	/** How many cases, and how many a verdict counts them as. */
	countedOf: (cases: readonly CaseRecord[]) => ({
		count: cases.length,
		threads: new Set(threadsOf(cases).values()).size,
	}),
	/** The cases of these names in an experiment, those with a run. */
	named: (
		records: RecordsReader,
		experiment: number,
		names: readonly string[],
	): CaseRecord[] =>
		names.flatMap((name) => records.cases.get(experiment, name) ?? []),
};
