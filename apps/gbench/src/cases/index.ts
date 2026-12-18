// cases (node-replay §3): a case is one recorded node input (node-replay#D4): the state before the node, the node it is
// written as, the run's configurable and start. Hides the checkpoints, tasks and calls it is read from.
// Never imports replay/.
import type { CaseRecord, Records } from "../records";

export { callsOfTask, casesOfRun, parentTaskOf } from "./case-extraction";
export { showCaseAnswer } from "./case-show";
export { casesFromRunsVerb } from "./cases-from-runs";

export const Cases = {
	named: (records: Records, name: string): CaseRecord | undefined =>
		records.cases.get(name),
	tagged: (records: Records, tag: string): CaseRecord[] =>
		records.cases.list(tag),
};
