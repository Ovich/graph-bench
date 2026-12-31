// A replay read as a run is, from what was kept of it: its call as the version's server received it, its model calls and its
// store calls as the hook saw them, its steps' times and its end from the sample. The records seen from it hold that one
// run beside the project's own, for whoever reads a run by its name; nothing of it is written, and no list of runs has it.
import { replayNameOf } from "@graph-bench/contracts";
import type {
	RecordsReader,
	RunFacts,
	RunRow,
	SampleRecord,
} from "../../records";

type RunRef = Pick<RunRow, "graphId" | "name">;
type RunTask = ReturnType<RecordsReader["tasks"]["list"]>[number];

const STARTED_BY = "replay";

const after = (startedAt: string, ms: number) =>
	new Date(Date.parse(startedAt) + ms).toISOString();

/** Its steps, each once it ran; the state a whole graph ended in is no step. */
const tasksOf = (sample: SampleRecord, startedAt: string): RunTask[] =>
	sample.nodes.flatMap(({ node, at, ms, isFinalState }, index) =>
		isFinalState
			? []
			: [
					{
						namespace: "",
						node,
						taskId: `${index + 1}`,
						step: index + 1,
						startedAt: after(startedAt, at ?? 0),
						...(ms === undefined
							? {}
							: { endedAt: after(startedAt, (at ?? 0) + ms) }),
					},
				],
	);

/** The records with the replay of this id among their runs, by the name given; none for no such replay. */
export function withReplay<R extends RecordsReader>(
	records: R,
	id: string,
	name = replayNameOf(id),
): { records: R; run: RunRow } | undefined {
	const sample = records.samples.get(id);
	if (!sample) return undefined;
	const its = records.cases.get(
		Number(/^exp:(\d+)\//.exec(id)?.[1]),
		sample.caseName,
	);
	const entries = records.entries.ofReplay(id);
	// sent again, it is its last call
	const root = entries
		.filter(({ entry, root }) => entry === root)
		.sort((one, other) => one.startedAt.localeCompare(other.startedAt))
		.at(-1);
	const startedAt = root?.startedAt ?? after(sample.at, -sample.ms);
	const end = sample.nodes.find(({ isFinalState }) => isFinalState);
	const run: RunRow = {
		graphId: its?.graph ?? root?.graph ?? "",
		name,
		// on a thread of its own: no other run is on it
		threadId: "",
		runId: root?.runId ?? id,
		startedBy: STARTED_BY,
		byBench: true,
		worktree: records.project.folder,
		commit: sample.commit,
		status: sample.failed ? "error" : "success",
		startedAt,
		endedAt: after(startedAt, sample.ms),
		...(sample.failed ? { error: sample.failed } : {}),
		input: sample.sources,
		...(end ? { values: end.output } : {}),
		caseName: sample.caseName,
	};
	const { input: _, values: __, ...facts } = run;
	const isIt = (of: RunRef) =>
		of.name === run.name && of.graphId === run.graphId;
	const { runs, range, tasks } = records;
	return {
		run,
		records: {
			...records,
			runs: {
				...runs,
				get: (of: RunRef) => (isIt(of) ? run : runs.get(of)),
				factsOf: (of: RunRef): RunFacts | undefined =>
					isIt(of) ? facts : runs.factsOf(of),
				ofRunId: (runId: string) =>
					runId === run.runId ? run : runs.ofRunId(runId),
				factsOfRunId: (runId: string): RunFacts | undefined =>
					runId === run.runId ? facts : runs.factsOfRunId(runId),
				headsBetween: () => [facts],
			},
			range: {
				...range,
				entriesBetween: () =>
					entries.map(({ entry, parentEntry, runId }) => ({
						entry,
						parentEntry: parentEntry ?? null,
						runId,
					})),
				recordedOf: () => ({
					calls: id,
					moves: id,
					input: true,
					output: end !== undefined,
					steps: false,
				}),
			},
			tasks: {
				...tasks,
				list: (of: RunRef) =>
					isIt(of) ? tasksOf(sample, startedAt) : tasks.list(of),
			},
		},
	};
}
