// What a case's step wrote when it was recorded (sequential-testing §4.1 item 6): the task's result as kept in the run's
// task records, what its label's tip shows as the original's recorded output.
import type { CaseRecord, Records } from "../records";

/** Each case's recorded result, by name; none for a case whose run kept no result of its task (a whole graph's, a
 * failed task's). Each run's tasks are read once. */
export function recordedResultsOf(
	records: Records,
	cases: readonly CaseRecord[],
): Map<string, unknown> {
	const results = new Map<string, unknown>();
	const byRun = Map.groupBy(
		cases,
		({ graph, sourceRun }) => `${graph}\n${sourceRun}`,
	);
	for (const held of byRun.values()) {
		const [first] = held;
		if (!first) continue;
		const tasks = records.state.tasksOf({
			graphId: first.graph,
			name: first.sourceRun,
		});
		const resultOf = new Map(
			tasks.flatMap(({ taskId, result }) =>
				result === undefined ? [] : [[taskId, result] as const],
			),
		);
		for (const found of held)
			if (resultOf.has(found.taskId))
				results.set(found.name, resultOf.get(found.taskId));
	}
	return results;
}
