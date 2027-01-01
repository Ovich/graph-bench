// Where a case's run stands in its thread, as somebody reads it: what the thread opens with, which of its runs it is.
import type { CaseRecorded } from "@graph-bench/contracts";
import {
	type CaseRecord,
	memoryOf,
	type RecordsReader,
} from "../../records/reader";
import { firstMessageOf, lastMessageOf } from "./first-words";

/** The newest runs of a graph that are looked through. */
const RUNS_READ = 5_000;

/** A case by where it was recorded, without the state it is replayed on. */
export interface CasePlace
	extends Pick<
		CaseRecord,
		"name" | "graph" | "group" | "thread" | "sourceRun" | "startedAt"
	> {
	/** The last message the run was given. */
	said: string;
}

export const casePlaceOf = ({
	name,
	graph,
	group,
	thread,
	sourceRun,
	startedAt,
	input,
}: CaseRecord): CasePlace => ({
	name,
	graph,
	...(group ? { group } : {}),
	...(thread ? { thread } : {}),
	sourceRun,
	startedAt,
	said: lastMessageOf(input),
});

/** Where each of these cases was recorded, by its name. */
export function casesRecorded(
	records: RecordsReader,
	cases: readonly CasePlace[],
): Map<string, CaseRecorded> {
	const turnsOf = new Map(
		[...new Set(cases.map(({ graph }) => graph))].map((graph) => [
			graph,
			threadsOfGraph(records, graph),
		]),
	);
	const openingOf = openingsOf(records);
	return new Map(
		cases.map((found) => {
			const { name, graph, group, said, sourceRun, startedAt } = found;
			const turns =
				(found.thread && turnsOf.get(graph)?.get(found.thread)) || [];
			const turn = turns.findIndex((run) => run.name === sourceRun) + 1;
			return [
				name,
				{
					...(group ? { title: group } : {}),
					opens: openingOf(graph, turns[0]?.name ?? sourceRun),
					said,
					...(turn ? { turn, turns: turns.length } : {}),
					at: startedAt,
				},
			];
		}),
	);
}

/** A graph's runs by thread, the first first: read again as runs come or go, not as each goes on. */
const threadsOfGraph = (
	records: RecordsReader,
	graph: string,
): ReadonlyMap<string, readonly { name: string }[]> =>
	records.keptUntilChanged(
		`threads of ${graph}`,
		() =>
			Map.groupBy(
				records.runs
					.heads({ graphId: graph, limit: RUNS_READ })
					.reverse()
					.map(({ name, threadId }) => ({ name, threadId })),
				({ threadId }) => threadId,
			),
		records.runsMadeMark,
	);

/** What a run was given never changes: its opening is read once. */
function openingsOf(
	records: RecordsReader,
): (graphId: string, name: string) => string {
	const all = memoryOf(
		records,
		"threads' openings",
		() => new Map<string, string>(),
	);
	// a name is given again once the runs are purged
	const forgotten = records.forgotten();
	return (graphId, name) => {
		const key = `${forgotten} ${graphId}/${name}`;
		const held = all.get(key);
		if (held !== undefined) return held;
		const run = records.runs.get({ graphId, name });
		const opening = run
			? firstMessageOf(records.entries.ofRun(run.runId)?.input ?? run.input)
			: "";
		// one still to be written is looked for again
		if (opening) all.set(key, opening);
		return opening;
	};
}
