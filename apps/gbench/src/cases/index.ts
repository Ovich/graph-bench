// cases (node-replay §3, store-capture §3): a case is one recorded node input (node-replay#D4): the state before the node,
// the node it is written as, the run's configurable and start; or a whole graph's invocation from the pool, its input and
// its pinned seed. Hides the checkpoints, tasks, calls and entries it is read from.
// Never imports replay/.
import { createHash } from "node:crypto";
import type { CaseRecord, Records } from "../records";
import { spreadOverConversations, tagValueOf } from "./proposed-mix";

export {
	type CaseRefusal,
	callsOfTask,
	casesOfRun,
	enclosingOf,
	NESTED_TASKS_NOT_KEPT,
	parentTaskOf,
} from "./case-extraction";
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
export { proposedMix } from "./proposed-mix";
export { type RecordedCases, recordedCases } from "./recorded-cases";
export {
	seedDeclaredIn,
	seedMissLines,
	seedResolved,
	undeclaredSearchHint,
} from "./seed-placeholders";

const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;
/** What the server puts beside a run's own config. */
const SERVER_KEYS =
	/^(__|langgraph|checkpoint|x-|(thread|run|assistant|graph)_id$)/;

/** What the node was asked, whenever and under whatever tag it was recorded: its state and config but for the ids a run is given. */
function inputOf(found: CaseRecord): string {
	const { graph, node, input } = found;
	// an empty state says nothing of what was asked
	if (!input || JSON.stringify(input) === "{}")
		return `${graph}/${found.sourceRun}/${found.taskId}`;
	const config = Object.entries(found.configurable).filter(
		([key]) => !SERVER_KEYS.test(key),
	);
	// a whole graph's case is its input on its seed (T89): the same input on another seed is another question (T131: an app's
	// conversations, each its own items, its ids in the input taken as a run's)
	const asked = JSON.stringify([input, config]).replace(UUID, "");
	if (found.seed)
		return `${graph}/${node}/${createHash("sha256").update(asked).update(JSON.stringify(found.seed)).digest("hex")}`;
	return `${graph}/${node}/${createHash("sha256").update(asked).digest("hex")}`;
}

/**
 * What each case counts as, by name: cases of one thread, the turns of one conversation, or of one recorded input are
 * not independent and count as one, joined through either. A run with no thread stands for itself.
 */
function threadsOf(cases: readonly CaseRecord[]): Map<string, string> {
	// T14: a group (a person, a source) is the unit before a thread
	const keys = new Map(
		cases.map(({ name, graph, thread, sourceRun, group }) => [
			name,
			group ? `group:${group}` : (thread ?? `${graph}/${sourceRun}`),
		]),
	);
	// a whole graph's case is its conversation alone, its root's thread (T131 reopened): never joined by its input
	for (const same of Map.groupBy(
		cases.filter((each) => !each.seed),
		inputOf,
	).values()) {
		const joined = new Set(same.map(({ name }) => keys.get(name)));
		const [kept = ""] = joined;
		if (joined.size > 1)
			for (const [name, key] of keys) if (joined.has(key)) keys.set(name, kept);
	}
	return keys;
}

/**
 * The one order an experiment's cases are taken in, so the first of them, however many, stand for them all: one of each
 * conversation before a second of any, the values of the tag the mix was balanced on in turn, the oldest first.
 */
function inFairOrder(
	records: Records,
	cases: readonly CaseRecord[],
	balance?: string,
): CaseRecord[] {
	const [first] = cases;
	const tagsOf = new Map(
		balance && first
			? records.poolOf(first.graph).map((each) => [each.case, each.tags])
			: [],
	);
	const threads = threadsOf(cases);
	const ordered: CaseRecord[] = [];
	let left = [...cases].sort(
		(one, other) =>
			one.startedAt.localeCompare(other.startedAt) ||
			one.name.localeCompare(other.name),
	);
	while (left.length) {
		const taken = new Set(
			spreadOverConversations(
				[
					...Map.groupBy(left, ({ sourceRun }) =>
						tagValueOf(tagsOf.get(sourceRun) ?? [], balance ?? ""),
					).values(),
				],
				left.length,
				left.length,
				({ name }) => threads.get(name) ?? name,
			),
		);
		ordered.push(...taken);
		left = left.filter((each) => !taken.has(each));
	}
	return ordered;
}

export const Cases = {
	/** A whole graph's case, from the pool: its seed pinned, replayed as its input on a new thread (store-capture §3). */
	isWholeGraph: (found: Pick<CaseRecord, "seed">): boolean =>
		found.seed !== undefined,
	inputOf,
	threadsOf,
	inFairOrder,
	/** How many cases, and how many a verdict counts them as. */
	countedOf: (cases: readonly CaseRecord[]) => ({
		count: cases.length,
		threads: new Set(threadsOf(cases).values()).size,
	}),
	/** The cases of these names, those there are. */
	named: (records: Records, names: readonly string[]): CaseRecord[] =>
		names.flatMap((name) => records.cases.get(name) ?? []),
};
