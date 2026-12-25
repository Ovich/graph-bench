// How long each node was at work: the time at least one of its tasks ran, so branches side by side count once.
import type { RunDetail } from "@graph-bench/contracts";
import { taskNodeOf } from "../calls";

export interface NodeBusy {
	tasks: number;
	/** Null: no task of it has a time of its own that was recorded. */
	busyMs: number | null;
	runMs: number;
	/** No other node ran inside it. */
	leaf: boolean;
}

/** `untilMs` (epoch): the run as far as then, for the playback. */
export function busyOfNodes(
	run: RunDetail,
	untilMs?: number,
): Map<string, NodeBusy> {
	const start = Date.parse(run.startedAt);
	const end = untilMs ?? (run.endedAt ? Date.parse(run.endedAt) : Date.now());
	const byNode = Map.groupBy(run.tasks, taskNodeOf);
	// a subgraph drawn as one node, whose own task was not recorded, is at work while anything in it is
	for (const id of [...byNode.keys()]) {
		const parent = id.split(":").slice(0, -1).join(":");
		if (parent && !byNode.has(parent))
			byNode.set(
				parent,
				run.tasks.filter((task) => taskNodeOf(task).startsWith(`${parent}:`)),
			);
	}
	const ids = [...byNode.keys()];
	return new Map(
		[...byNode].map(([id, tasks]): [string, NodeBusy] => {
			const spans = tasks
				// with no end recorded in a run that ended, or only its step's, its own time was never seen
				.filter((task) => !task.isStepTime && (task.endedAt || !run.endedAt))
				.map((task): [number, number] => [
					Date.parse(task.startedAt),
					task.endedAt ? Date.parse(task.endedAt) : end,
				])
				.sort((a, b) => a[0] - b[0]);
			let busyMs = 0;
			let until = Number.NEGATIVE_INFINITY;
			for (const [from, to] of spans) {
				busyMs += Math.max(0, to - Math.max(from, until));
				until = Math.max(until, to);
			}
			return [
				id,
				{
					tasks: tasks.length,
					busyMs: spans.length > 0 ? busyMs : null,
					runMs: Math.max(1, end - start),
					leaf: !ids.some((other) => other.startsWith(`${id}:`)),
				},
			];
		}),
	);
}
