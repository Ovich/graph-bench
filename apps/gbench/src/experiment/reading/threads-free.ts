// The threads of an experiment's graph that no case names: `gbench case` lists them all, the page those that came in since
// it opened, while cases of its list wait for their run.
import { idSaidOf, type ThreadsUnnamed } from "@graph-bench/contracts";
import { inputInShort } from "../../cases/reading";
import type { ExperimentRecord, RecordsReader } from "../../records/reader";
import { keptOverRuns } from "./kept-over-runs";

/** The newest runs of the graph its threads are told from. */
const RUNS_READ = 2_000;
/** Threads the page is given, the latest; the others are counted. */
const THREADS_SHOWN = 12;

type ThreadRun = ReturnType<RecordsReader["runs"]["withThreads"]>[number];

/** A thread with its runs of the graph, the oldest first; `thread` is the run's own name where it had none. */
export interface ThreadThere {
	thread: string;
	runs: ThreadRun[];
}

/** The graph's threads, each with its runs in order. */
const threadsOf = (newestFirst: readonly ThreadRun[]): ThreadThere[] =>
	[...Map.groupBy(newestFirst, ({ thread }) => thread)].map(
		([thread, runs]) => ({ thread, runs: runs.toReversed() }),
	);

/** The graph's threads, the one with the newest run first. */
export const threadsOfGraph = (records: RecordsReader, graph: string) =>
	threadsOf(records.runs.withThreads(graph, RUNS_READ));

/** Those none of whose runs fills a case. */
export function threadsFree(
	threads: readonly ThreadThere[],
	filled: Iterable<{ sourceRun: string }>,
): ThreadThere[] {
	const taken = new Set([...filled].map(({ sourceRun }) => sourceRun));
	return threads.filter(({ runs }) => !runs.some(({ run }) => taken.has(run)));
}

/** What a run was given, in a few words: how one is known among others. */
export function saidTo(
	records: RecordsReader,
	graph: string,
	{ run, runId }: ThreadRun,
): string {
	// the app's own input first: it is there once and for good, the run's row holds its final state too, heavy to read
	const said = keptOverRuns<string>(records, "what runs were given");
	const known = said.get(`${graph}/${runId}`);
	if (known !== undefined) return known;
	const entry = records.entries.ofGraphRun(graph, runId);
	const input =
		entry?.input ?? records.runs.get({ graphId: graph, name: run })?.input;
	const words = input === undefined ? "" : inputInShort(input);
	if (entry?.input !== undefined) said.set(`${graph}/${runId}`, words);
	return words;
}

/** The cases of an experiment with a run, by the run; none where no thread is to be named: every case has its run, or it ended. */
export function runsFilling(
	records: RecordsReader,
	{ n, ended, setup }: ExperimentRecord,
): { sourceRun: string }[] | undefined {
	if (ended) return undefined;
	const names = Object.keys(setup.file.read.cases);
	const filled = names.flatMap((name) => records.cases.get(n, name) ?? []);
	return filled.length === names.length
		? undefined
		: filled.map(({ sourceRun }) => ({ sourceRun }));
}

/** None once every case of the list has its run, or it ended: nothing is read then. */
export function threadsUnnamed(
	records: RecordsReader,
	{ opened, setup }: ExperimentRecord,
	filled: ReturnType<typeof runsFilling>,
): ThreadsUnnamed | undefined {
	if (!filled) return undefined;
	const { workOn } = setup.file.read;
	// a case may name a run from before it opened, its thread gone on since: read too, so that its thread is told
	const runs = [
		{ since: opened },
		{ names: filled.map(({ sourceRun }) => sourceRun) },
	].flatMap((which) => records.runs.withThreads(workOn.graph, -1, which));
	const threads = threadsFree(threadsOf(runs), filled)
		.toReversed()
		// by when each began: one that goes on stays where it is
		.sort(({ runs: [one] }, { runs: [other] }) =>
			(one as ThreadRun).startedAt < (other as ThreadRun).startedAt ? -1 : 1,
		);
	if (!threads.length) return undefined;
	const isRunning = ({ runs }: ThreadThere) =>
		runs.some(({ status, isAsking }) => status === "running" && !isAsking);
	const ids = threads.map(({ thread }) => thread);
	return {
		count: threads.length,
		running: threads.filter(isRunning).length,
		latest: threads.slice(-THREADS_SHOWN).map((each) => {
			const last = each.runs.at(-1) as ThreadRun;
			return {
				thread: idSaidOf(each.thread, ids),
				said: saidTo(records, workOn.graph, each.runs[0] as ThreadRun),
				runs: each.runs.length,
				...(isRunning(each)
					? { is: "running" as const }
					: last.isAsking
						? { is: "interrupted" as const }
						: { endedAt: last.endedAt ?? last.startedAt }),
			};
		}),
	};
}
