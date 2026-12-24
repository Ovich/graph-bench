// cases (node-replay §3, store-capture §3): a case is one recorded node input (node-replay#D4): the state before the node,
// the node it is written as, the run's configurable and start; or a whole graph's invocation from the pool, its input and
// its pinned seed. Hides the checkpoints, tasks, calls and entries it is read from.
// Never imports replay/.
import type { CaseRecord, Records } from "../records";
import { saidIn } from "./conversations";
import { conversationOf, inputOf, threadsOf } from "./threads";

export {
	type CaseRefusal,
	callsOfTask,
	casesOfRun,
	enclosingOf,
	NESTED_TASKS_NOT_KEPT,
	parentTaskOf,
} from "./case-extraction";
export {
	addressesWithNoRun,
	type CaseSource,
	caseSourcesOf,
	FROM_FORM,
	sourceText,
} from "./case-sources";
export { type CasesFound, casesAsked } from "./cases-asked";
export {
	type ConversationPlayed,
	conversationsPlayed,
} from "./conversations";
export { drawOrder, type ListedCase } from "./fair-order";
export { firstWordsOf } from "./first-words";
export {
	type PoolAsked,
	type PooledCases,
	pooledCases,
	secretShapedLine,
} from "./pool-cases";
export { type RecordedCases, recordedCases } from "./recorded-cases";
export {
	seedDeclaredIn,
	seedMissLines,
	seedResolved,
	undeclaredSearchHint,
} from "./seed-placeholders";

export const Cases = {
	/** A whole graph's case, from the pool: its seed pinned, replayed as its input on a new thread (store-capture §3). */
	isWholeGraph: (found: Pick<CaseRecord, "seed">): boolean =>
		found.seed !== undefined,
	inputOf,
	threadsOf,
	conversationOf,
	saidIn,
	/** How many cases, and how many a verdict counts them as. */
	countedOf: (cases: readonly CaseRecord[]) => ({
		count: cases.length,
		threads: new Set(threadsOf(cases).values()).size,
	}),
	/** The cases of these names, those there are. */
	named: (records: Records, names: readonly string[]): CaseRecord[] =>
		names.flatMap((name) => records.cases.get(name) ?? []),
	/** Kept in the records from here on, each with its seed: what every replay of them starts on. */
	pinned: (records: Records, found: readonly CaseRecord[]): void => {
		for (const { added: _, ...each } of found)
			if (!records.cases.get(each.name)) records.cases.add(each);
	},
};
