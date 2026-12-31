// cases (node-replay §3, store-capture §3): a case is one input to a graph, named in an experiment's file and filled by a
// run: of a step, the state before it, the node it is written as, the run's configurable and start; of a whole graph, its
// input and its seed. Hides the checkpoints, tasks, calls and entries it is read from. Never imports replay/.
import { CasesReading } from "./reading";

export {
	earlierRunsLeftOut,
	graphReplayLacks,
	secretShapedLine,
} from "./graph-replay-lacks";
export {
	type CasePlace,
	callsOfTask,
	casePlaceOf,
	casesOfRun,
	casesRecorded,
	enclosingOf,
	firstMessageOf,
	inFewWords,
	inputInShort,
	NESTED_TASKS_NOT_KEPT,
	parentTaskOf,
} from "./reading";
export type { CaseRefusal } from "./reading/case-extraction";
export { CALLS_UNKEPT, type RunAsCase, runAsCase } from "./run-as-case";

export const Cases = CasesReading;
