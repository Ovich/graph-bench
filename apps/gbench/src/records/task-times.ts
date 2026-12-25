// When a task ended, where only its thread's history told of it: the history times checkpoints, not tasks, and a step
// lasted from the checkpoint before it to its own. Worked out on reading, for runs recorded before this too.
import type { Database } from "bun:sqlite";
import type { RunCheckpoint, RunTask } from "@graph-bench/contracts";
import { startOfRun } from "./run-times";

/** Kept for what a replay gave: it says what ran, never when. */
export const NO_TIME = "";

/** An end no later than its start was never the task's: the history's one moment, written twice. */
const isTimed = (task: RunTask) =>
	task.endedAt !== undefined &&
	Date.parse(task.endedAt) > Date.parse(task.startedAt);

type Step = { namespace: string; step: number };
const keyOf = ({ namespace, step }: Step) => `${namespace}|${step}`;

/** The times of each step's checkpoints: the stream's, and the thread's history's. */
function checkpointTimesOf(
	database: Database,
	run: { graphId: string; name: string },
): (step: Step) => string[] {
	const rows = database
		.query<Step & { created_at: string }, [string, string, string]>(
			"SELECT namespace, step, created_at FROM checkpoint_states WHERE graph_id = ? AND run_name = ? AND created_at <> ? ORDER BY rowid",
		)
		.all(run.graphId, run.name, NO_TIME);
	const byStep = Map.groupBy(rows, keyOf);
	return (step) => (byStep.get(keyOf(step)) ?? []).map((row) => row.created_at);
}

export function withStepTimes(
	database: Database,
	run: { graphId: string; name: string },
	tasks: RunTask[],
): RunTask[] {
	if (tasks.every(isTimed)) return tasks;
	const timesOf = checkpointTimesOf(database, run);
	const inStep = Map.groupBy(tasks, keyOf);
	const runStart = startOfRun(database, run) ?? NO_TIME;
	const startOf = (task: RunTask): string => {
		// a run that went on with its thread has its first task from the checkpoint it went on from, made before it
		if (task.startedAt !== NO_TIME)
			return Date.parse(task.startedAt) < Date.parse(runStart)
				? runStart
				: task.startedAt;
		const [before] = timesOf({ ...task, step: task.step - 1 });
		if (before) return before;
		// no checkpoint of its subgraph tells: not before the task it runs in, else the run
		const id = task.namespace.split("|").at(-1)?.split(":")[1];
		const above = id && tasks.find((each) => each.taskId === id);
		if (above) return startOf(above);
		return runStart;
	};
	return tasks.map((read) => {
		const { endedAt, ...task } = { ...read, startedAt: startOf(read) };
		if (isTimed({ ...task, endedAt })) return { ...task, endedAt };
		// a thread gone back has a step twice: the first checkpoint after this one's start is its own
		const end = timesOf(task).find(
			(at) => Date.parse(at) >= Date.parse(task.startedAt),
		);
		// a step that failed left no checkpoint: nothing tells when
		if (!end) return task;
		return {
			...task,
			endedAt: end,
			...((inStep.get(keyOf(task))?.length ?? 0) > 1
				? { isStepTime: true as const }
				: {}),
		};
	});
}

/** A checkpoint a replay gave has the time its step has in the history, else none. */
export function withTimes(
	database: Database,
	run: { graphId: string; name: string },
	checkpoints: (RunCheckpoint & { createdAt: string })[],
): RunCheckpoint[] {
	if (checkpoints.every((each) => each.createdAt !== NO_TIME))
		return checkpoints;
	const timesOf = checkpointTimesOf(database, run);
	return checkpoints.map(({ createdAt, ...checkpoint }) => {
		const at = createdAt || timesOf(checkpoint)[0];
		return { ...checkpoint, ...(at ? { createdAt: at } : {}) };
	});
}
