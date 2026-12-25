// When a task ended, where only its thread's history told of it: the history times checkpoints, not tasks, and a step
// lasted from the checkpoint before it to its own. Worked out on reading, for runs recorded before this too.
import type { Database } from "bun:sqlite";
import type { RunTask } from "@graph-bench/contracts";

/** An end no later than its start was never the task's: the history's one moment, written twice. */
const isTimed = (task: RunTask) =>
	task.endedAt !== undefined &&
	Date.parse(task.endedAt) > Date.parse(task.startedAt);

export function withStepTimes(
	database: Database,
	run: { graphId: string; name: string },
	tasks: RunTask[],
): RunTask[] {
	if (tasks.every(isTimed)) return tasks;
	const stepOf = (at: { namespace: string; step: number }) =>
		`${at.namespace}|${at.step}`;
	const checkpoints = Map.groupBy(
		database
			.query<
				{ namespace: string; step: number; created_at: string },
				[string, string]
			>(
				"SELECT namespace, step, created_at FROM checkpoint_states WHERE graph_id = ? AND run_name = ? ORDER BY rowid",
			)
			.all(run.graphId, run.name),
		stepOf,
	);
	const inStep = Map.groupBy(tasks, stepOf);
	return tasks.map((task) => {
		if (isTimed(task)) return task;
		const { endedAt: _, ...untimed } = task;
		const start = Date.parse(task.startedAt);
		// a thread gone back has a step twice: the first checkpoint after this one's start is its own
		const end = checkpoints
			.get(stepOf(task))
			?.find(({ created_at }) => Date.parse(created_at) >= start);
		// a step that failed left no checkpoint: nothing tells when
		if (!end) return untimed;
		return {
			...untimed,
			endedAt: end.created_at,
			...((inStep.get(stepOf(task))?.length ?? 0) > 1
				? { isStepTime: true as const }
				: {}),
		};
	});
}
