// Which model calls a task made. A call the capture hook saw names its task. Any other names its node path and step,
// so the task is the one of that node, at that step, at work when the call was sent; where several such tasks ran side
// by side the call could be any of theirs, and it is given to each as one of several, never to one by a guess.
import {
	type CallRow,
	isModelCall,
	type RunDetail,
	type RunTask,
} from "@graph-bench/contracts";

export interface TaskCalls {
	/** Made by this task. */
	own: CallRow[];
	/** Made by this task or by one that ran beside it. */
	shared: CallRow[];
}

export interface CallLinks {
	ofTask: Map<string, TaskCalls>;
	/** The tasks a call may be of, by its number: one, when it is known. */
	tasksOf: Map<string, RunTask[]>;
	/** For a task inside a subgraph: the run's own step that held it, the one State counts. */
	rootStepOf: Map<string, number>;
}

/** A task is timed when its event arrives, a call when it is sent: recorded runs have calls up to 5 ms before their task. */
const CLOCKS_APART_MS = 50;

/** A task's node as Graph names it, its subgraphs' nodes first: `research:think`. */
export function taskNodeOf(task: Pick<RunTask, "namespace" | "node">): string {
	const path = task.namespace
		.split("|")
		.filter(Boolean)
		.map((segment) => segment.split(":")[0]);
	return [...path, task.node].join(":");
}

/** A call's node as Graph names it: its path, `research:think`. */
export const callNodeOf = (row: CallRow): string =>
	(row.path.length > 0 ? row.path : [row.node]).join(":");

const overlaps = (task: RunTask, row: CallRow): boolean => {
	if (!row.sentAt) return true;
	const sent = Date.parse(row.sentAt);
	return (
		Date.parse(task.startedAt) - CLOCKS_APART_MS <= sent &&
		(!task.endedAt || sent <= Date.parse(task.endedAt) + CLOCKS_APART_MS)
	);
};
/** Whether `inner` ran inside `outer`: its namespace goes through it, by the task's id where the namespace has one. */
function ranInside(inner: RunTask, outer: RunTask): boolean {
	const before = outer.namespace ? `${outer.namespace}|` : "";
	if (!inner.namespace.startsWith(before)) return false;
	const [segment = ""] = inner.namespace.slice(before.length).split("|");
	const [node, id] = segment.split(":");
	if (node !== outer.node) return false;
	if (id) return id === outer.taskId;
	return (
		Date.parse(inner.startedAt) >=
			Date.parse(outer.startedAt) - CLOCKS_APART_MS &&
		(!outer.endedAt || Date.parse(inner.startedAt) <= Date.parse(outer.endedAt))
	);
}

export function linkCalls(run: RunDetail, rows: CallRow[]): CallLinks {
	const at = (node: string, step: number) => `${node} ${step}`;
	const tasks = Map.groupBy(run.tasks, (task) =>
		at(taskNodeOf(task), task.step),
	);
	const ofTask = new Map<string, TaskCalls>(
		run.tasks.map((task) => [task.taskId, { own: [], shared: [] }]),
	);
	const tasksOf = new Map<string, RunTask[]>();
	for (const row of rows.filter(isModelCall)) {
		const named = run.tasks.find((task) => task.taskId === row.taskId);
		const held = named
			? [named]
			: (tasks.get(at(callNodeOf(row), row.step)) ?? []).filter((task) =>
					overlaps(task, row),
				);
		if (row.number) tasksOf.set(row.number, held);
		for (const task of held)
			ofTask.get(task.taskId)?.[held.length === 1 ? "own" : "shared"].push(row);
	}
	// a subgraph's node made the calls its own tasks made
	const inner = run.tasks.filter((task) => task.namespace);
	const rootStepOf = new Map<string, number>();
	for (const outer of run.tasks) {
		const mine = inner.filter((task) => ranInside(task, outer));
		if (mine.length === 0) continue;
		const ids = new Set(mine.map((task) => task.taskId));
		if (!outer.namespace)
			for (const task of mine) rootStepOf.set(task.taskId, outer.step);
		const calls = new Set(
			mine.flatMap((task) => {
				const held = ofTask.get(task.taskId);
				return held ? [...held.own, ...held.shared] : [];
			}),
		);
		const own = ofTask.get(outer.taskId) as TaskCalls;
		for (const row of calls) {
			const held = tasksOf.get(row.number ?? "") ?? [];
			own[held.every((task) => ids.has(task.taskId)) ? "own" : "shared"].push(
				row,
			);
		}
	}
	for (const held of ofTask.values())
		for (const part of [held.own, held.shared])
			part.sort((a, b) => a.seq - b.seq);
	return { ofTask, tasksOf, rootStepOf };
}

/** The calls of every task of `node` at one of the run's own steps: they cannot be another step's, which ran before or after. */
export function callsOfStep(
	run: RunDetail,
	links: CallLinks,
	step: number,
	node?: string | null,
): CallRow[] {
	const held = run.tasks
		.filter(
			(task) =>
				task.namespace === "" &&
				task.step === step &&
				(!node || task.node === node),
		)
		.flatMap((task) => {
			const calls = links.ofTask.get(task.taskId);
			return calls ? [...calls.own, ...calls.shared] : [];
		});
	return [...new Set(held)].sort((a, b) => a.seq - b.seq);
}
