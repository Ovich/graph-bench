// cases (node-replay §3, store-capture §3): a case is one recorded node input (node-replay#D4): the state before the node,
// the node it is written as, the run's configurable and start; or a whole graph's invocation from the pool, its input and
// its pinned seed. Hides the checkpoints, tasks, calls and entries it is read from.
// Never imports replay/.
import type { CaseRecord, Records, RecordsReader } from "../records";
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
	addressesWithNoRun,
	type CaseSource,
	caseSourcesOf,
	FROM_FORM,
	sourceText,
} from "./case-sources";
export { type CasesFound, casesAsked } from "./cases-asked";
export {
	type CasePlace,
	type ConversationPlayed,
	casePlaceOf,
	casesRecorded,
	conversationsPlayed,
	playingStretch,
	runsRecorded,
} from "./conversations";
export { conversationsThere, drawOrder, type ListedCase } from "./fair-order";
export { firstMessageOf, inFewWords } from "./first-words";
export {
	type PoolAsked,
	type PooledCases,
	pooledCases,
	secretShapedLine,
} from "./pool-cases";
export { type RecordedCases, recordedCases } from "./recorded-cases";

export { type Lacking, lackingTexts, stepCasesSaid } from "./step-cases";

const numbered = new Intl.Collator("en", { numeric: true });

interface RecordedAt {
	name: string;
	startedAt?: string | undefined;
}

/** The first recorded first; one that is kept no more last. */
export function inOrderRecorded(
	{ name: one, startedAt: a }: RecordedAt,
	{ name: other, startedAt: b }: RecordedAt,
): number {
	if (a !== b) return a === undefined || (b && a > b) ? 1 : -1;
	return numbered.compare(one, other);
}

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
	named: (records: RecordsReader, names: readonly string[]): CaseRecord[] =>
		names.flatMap((name) => records.cases.get(name) ?? []),
	/** These names in the order their cases were recorded, the first of them first; one that is kept no more goes last. */
	asRecorded: (records: Records, names: readonly string[]): string[] => {
		const recordedAt = new Map(
			Cases.named(records, names).map((each) => [each.name, each.startedAt]),
		);
		return [...names].sort((one, other) =>
			inOrderRecorded(
				{ name: one, startedAt: recordedAt.get(one) },
				{ name: other, startedAt: recordedAt.get(other) },
			),
		);
	},
	/** Kept in the records from here on, each with its seed: what every replay of them starts on. */
	pinned: (records: Records, found: readonly CaseRecord[]): void => {
		for (const { added: _, ...each } of found)
			if (!records.cases.get(each.name)) records.cases.add(each);
	},
};
