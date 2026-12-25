// The threads of an experiment's graph that no case names: `gbench case` lists them all, the page those that came in since
// it opened, while cases of its list wait for their run.
import { idSaidOf, type ThreadsUnnamed } from "@graph-bench/contracts";
import { inputInShort } from "../cases";
import { type ExperimentRecord, Records } from "../records";

/** The newest runs of the graph its threads are told from. */
const RUNS_READ = 2_000;
/** Threads the page is given, the latest; the others are counted. */
const THREADS_SHOWN = 12;

type ThreadRun = ReturnType<Records["runs"]["withThreads"]>[number];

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
export const threadsOfGraph = (records: Records, graph: string) =>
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
	records: Records,
	graph: string,
	{ run, runId }: ThreadRun,
): string {
	// the app's own input first: it is there once and for good, the run's row holds its final state too, heavy to read
	const said = Records.memoryOf(
		records,
		"what runs were given",
		() => new Map<string, string>(),
	);
	const known = said.get(`${graph}/${runId}`);
	if (known !== undefined) return known;
	const entry = records.entries.ofGraphRun(graph, runId);
	const input =
		entry?.input ?? records.runs.get({ graphId: graph, name: run })?.input;
	const words = input === undefined ? "" : inputInShort(input);
	if (entry?.input !== undefined) said.set(`${graph}/${runId}`, words);
	return words;
}

/** None once every case of the list has its run, or it ended: nothing is read then. */
export function threadsUnnamed(
	records: Records,
	{ n, opened, ended, setup }: ExperimentRecord,
): ThreadsUnnamed | undefined {
	if (ended) return undefined;
	const { workOn, cases } = setup.file.read;
	const names = Object.keys(cases);
	const filled = names.flatMap((name) => records.cases.get(n, name) ?? []);
	if (filled.length === names.length) return undefined;
	return records.keptUntilChanged(`threads unnamed of exp:${n}`, () => {
		// a case may name a run from before it opened, its thread gone on since
		const from = [opened, ...filled.map(({ startedAt }) => startedAt)]
			.sort()
			.at(0);
		const threads = threadsFree(
			threadsOf(records.runs.withThreads(workOn.graph, -1, from)),
			filled,
		)
			.map(({ thread, runs }) => ({
				thread,
				runs: runs.filter(({ startedAt }) => startedAt >= opened),
			}))
			.filter(({ runs }) => runs.length)
			// by when each began: one that goes on stays where it is
			.sort(({ runs: [one] }, { runs: [other] }) =>
				(one as ThreadRun).startedAt < (other as ThreadRun).startedAt ? -1 : 1,
			);
		if (!threads.length) return undefined;
		const isRunning = ({ runs }: ThreadThere) =>
			runs.some(({ status }) => status === "running");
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
						? {}
						: { endedAt: last.endedAt ?? last.startedAt }),
				};
			}),
		};
	});
}
