// cases (node-replay §3, store-capture §3): a case is one recorded node input (node-replay#D4): the state before the node,
// the node it is written as, the run's configurable and start; or a whole graph's invocation from the pool, its input and
// its pinned seed. Hides the checkpoints, tasks, calls and entries it is read from.
// Never imports replay/.
import type { CaseRecord, Records } from "../records";

export {
	type CaseRefusal,
	callsOfTask,
	casesOfRun,
	enclosingOf,
	NESTED_TASKS_NOT_KEPT,
	parentTaskOf,
} from "./case-extraction";
export { experimentLabellingOf } from "./case-labels";
export {
	type CaseSource,
	caseSourcesOf,
	FROM_FORM,
	sourceText,
} from "./case-sources";
export { type CasesFound, casesAsked } from "./cases-asked";
export {
	type PoolAsked,
	type PooledCases,
	pooledCases,
	secretShapedLine,
} from "./pool-cases";
export { proposedMix, tagValueOf } from "./proposed-mix";
export { type RecordedCases, recordedCases } from "./recorded-cases";
export { recordedResultsOf } from "./recorded-result";
export {
	seedMissLines,
	seedResolved,
	undeclaredSearchHint,
} from "./seed-placeholders";

import { inputOf, threadsOf } from "./threads";

export const Cases = {
	/** A whole graph's case, from the pool: its seed pinned, replayed as its input on a new thread (store-capture §3). */
	isWholeGraph: (found: Pick<CaseRecord, "seed">): boolean =>
		found.seed !== undefined,
	inputOf,
	threadsOf,
	/** How many cases, and how many a verdict counts them as. */
	countedOf: (cases: readonly CaseRecord[]) => ({
		count: cases.length,
		threads: new Set(threadsOf(cases).values()).size,
	}),
	/** The cases of these names, those there are. */
	named: (records: Records, names: readonly string[]): CaseRecord[] =>
		names.flatMap((name) => records.cases.get(name) ?? []),
};
