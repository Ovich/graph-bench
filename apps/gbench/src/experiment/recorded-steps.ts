// A graph's steps as its runs recorded them: which ran between two of them, and what a case's own recorded run gave from the
// step worked on to the final one.
import type { ExperimentFile } from "@graph-bench/contracts";
import { Cases } from "../cases";
import { caseStoreView } from "../compare";
import type {
	CaseRecord,
	Records,
	SampleRecord,
	TaskIoRecord,
} from "../records";

/** The steps of a run from one to a later one, both in; none when the later never ran after it. */
export function stepsBetween(
	tasks: readonly TaskIoRecord[],
	from: string,
	to: string,
): string[] | undefined {
	const top = tasks.filter(
		(task) => task.namespace === "" || task.node === from,
	);
	const first = top.find((task) => task.node === from);
	const last =
		first && top.find((task) => task.node === to && task.step >= first.step);
	if (!first || !last) return undefined;
	return [
		...new Set(
			top
				.filter((task) => task.step >= first.step && task.step <= last.step)
				.map((task) => task.node),
		),
	];
}

/** Each case's outputs as recorded, from the step worked on to the final one, as a replay of it would be read. */
export function recordedSamples(
	{ workOn, final }: ExperimentFile,
	cases: readonly CaseRecord[],
	records: Records,
): SampleRecord[] {
	return cases.flatMap((found) => {
		const { name, graph, sourceRun, taskId, input } = found;
		const run = records.runs.get({ graphId: graph, name: sourceRun });
		const tasks = run ? records.state.tasksOf(run) : [];
		// a whole graph: every step's output, and its final state as a node named after it (store-capture §3)
		const isWhole = Cases.isWholeGraph(found);
		const own = isWhole ? 0 : tasks.findIndex((task) => task.taskId === taskId);
		if (own < 0 || (isWhole && !run)) return [];
		// a root's case: its nested graphs' calls too, as a replay of it holds them (T130)
		const entry = isWhole ? records.entries.get(taskId) : undefined;
		const store = caseStoreView(
			found,
			entry
				? records.entries
						.treeOf(entry)
						.flatMap((each) => records.entries.storeOps(each))
						.sort((one, other) => one.seq - other.seq)
				: [],
			{ thread_id: found.thread, run_id: run?.runId },
		);
		const last =
			final && final.step !== workOn.step
				? tasks.findIndex(
						({ node, namespace }, at) =>
							at > own && node === final.step && !namespace,
					)
				: own;
		return [
			{
				id: name,
				caseName: name,
				version: "",
				commit: "",
				nodes: [
					...(isWhole ? tasks : tasks.slice(own, last + 1 || own + 1))
						.filter(({ result }) => result !== undefined)
						.map(({ node, result }) => ({ node, output: result })),
					// an app's invocation keeps no final state: nothing recorded to try a question on
					...(isWhole && run?.values !== undefined
						? [
								{
									node: graph,
									output: run.values,
									isFinalState: true as const,
								},
							]
						: []),
				],
				sources: input,
				calls: [],
				cost: 0,
				cache: { read: 0, write: 0 },
				ms: 0,
				at: "",
				// T57, T70: a reader gets the store as in the draw, the recorded run's own calls on its seed
				...(store ? { store } : {}),
			},
		];
	});
}
