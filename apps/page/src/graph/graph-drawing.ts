// The run drawn on its graph (see-graph#D26): `/graph?xray=1`'s nodes, grouped by subgraph, each lit by the run's tasks.
import type { RunDetail, RunTask } from "@graph-bench/contracts";

/** `/assistants/{id}/graph?xray=1` as the server sends it. */
export interface ServedGraph {
	nodes: Array<{ id: string; type?: string; data?: unknown }>;
	edges: Array<{ source: string; target: string; conditional?: boolean }>;
}

/** `waiting` is a static interrupt: held before the node runs, told apart from a node that ran into `interrupt()` (v2-F10). */
export type NodeRunState =
	| "ran"
	| "running"
	| "interrupted"
	| "waiting"
	| "failed";

export interface DrawnNode {
	id: string;
	label: string;
	/** The subgraph box it sits in, if any. */
	parent?: string;
	isSubgraph: boolean;
	isTerminal: boolean;
	/** Known only from the run, not from today's structure (inside a subgraph the server does not expand). */
	fromRun: boolean;
	state?: NodeRunState;
}

export interface GraphPicture {
	nodes: DrawnNode[];
	edges: Array<{ source: string; target: string; conditional: boolean }>;
	/** The run's nodes missing from today's structure (see-graph PD75). */
	stale: string[];
}

const isTerminal = (id: string) => id === "__start__" || id === "__end__";

/** A served node that is a compiled graph the server did not expand (JS's xray keeps a `Send` subgraph whole). */
function isCompiledGraph(node: ServedGraph["nodes"][number]): boolean {
	const data = node.data as { id?: unknown } | undefined;
	return Array.isArray(data?.id) && data.id.includes("CompiledStateGraph");
}

/** A task's drawing id: its namespace's node names, then its own (`publish:post`). */
export function drawingIdOf(task: Pick<RunTask, "namespace" | "node">): string {
	const path = task.namespace
		.split("|")
		.filter(Boolean)
		.map((segment) => segment.split(":")[0]);
	return [...path, task.node].join(":");
}

function stateOf(
	tasks: RunTask[],
	run: RunDetail,
	drawingId: string,
): NodeRunState | undefined {
	const own = tasks.filter((task) => drawingIdOf(task) === drawingId);
	if (run.interrupt?.node === drawingId && run.status !== "running")
		return run.interrupt.kind === "static" ? "waiting" : "interrupted";
	if (own.length === 0) return undefined;
	if (own.some((task) => task.error)) return "failed";
	if (own.some((task) => task.endedAt === undefined))
		return run.status === "running" || run.status === "pending"
			? "running"
			: "ran";
	return "ran";
}

export function pictureOf(served: ServedGraph, run?: RunDetail): GraphPicture {
	const servedIds = new Set(served.nodes.map((node) => node.id));
	const groups = new Set<string>();
	for (const node of served.nodes) {
		const [first, ...rest] = node.id.split(":");
		if (rest.length > 0 && first) groups.add(first);
		if (isCompiledGraph(node)) groups.add(node.id);
	}
	const nodes: DrawnNode[] = served.nodes.map((node) => {
		const parts = node.id.split(":");
		return {
			id: node.id,
			label: parts[parts.length - 1] ?? node.id,
			parent: parts.length > 1 ? parts[0] : undefined,
			isSubgraph: false,
			isTerminal: isTerminal(node.id),
			fromRun: false,
		};
	});
	// A group named only by its children's prefix gets its own box.
	for (const group of groups)
		if (!servedIds.has(group))
			nodes.push({
				id: group,
				label: group,
				isSubgraph: true,
				isTerminal: false,
				fromRun: false,
			});
	for (const node of nodes) if (groups.has(node.id)) node.isSubgraph = true;
	const stale: string[] = [];
	if (run) {
		const runIds = new Set(run.tasks.map(drawingIdOf));
		for (const id of runIds) {
			if (servedIds.has(id) || groups.has(id)) continue;
			const parent = id.split(":").slice(0, -1).join(":");
			if (parent && groups.has(parent))
				nodes.push({
					id,
					label: id.split(":").pop() ?? id,
					parent,
					isSubgraph: false,
					isTerminal: false,
					fromRun: true,
				});
			else stale.push(id);
		}
		for (const node of nodes)
			node.state = node.isTerminal
				? undefined
				: stateOf(run.tasks, run, node.id);
	}
	// Edges into a group's children are drawn to the group itself (`publish:post` → `publish`) when the group is drawn as a box.
	const edges = served.edges.map((edge) => ({
		source: edge.source,
		target: edge.target,
		conditional: edge.conditional === true,
	}));
	return { nodes, edges, stale };
}

/** The line that resumes a run's interrupt (see-graph#D15, #D40 (5)): a hint for a dynamic one, the runnable line for a static one. */
export function resumeLineOf(run: RunDetail): string | undefined {
	if (!run.interrupt) return undefined;
	const thread = `${run.graphId}/thread:${run.threadId}`;
	return run.interrupt.kind === "dynamic"
		? `answer it: gbench resume ${thread} --value <your answer>`
		: `gbench resume ${thread}`;
}

/** The moments a run can be scrubbed to (see-graph#D26): before its first task, each task's start, its end. */
export function playbackMomentsOf(run: RunDetail): number[] {
	const starts = [
		...new Set(run.tasks.map((task) => new Date(task.startedAt).getTime())),
	].sort((a, b) => a - b);
	const first = starts[0];
	if (first === undefined) return [];
	const lastSeen = Math.max(
		...run.tasks.map((task) =>
			new Date(task.endedAt ?? task.startedAt).getTime(),
		),
		run.endedAt ? new Date(run.endedAt).getTime() : 0,
	);
	return [
		first - 1,
		...starts,
		Math.max(lastSeen, (starts[starts.length - 1] ?? first) + 1),
	];
}

/** The run as it stood at `moment`: tasks started by then, ended only if they had; before its first task, the interrupt it resumed. */
export function runAtMoment(
	run: RunDetail,
	moment: number,
	resumedFrom?: RunDetail["interrupt"],
): RunDetail {
	const ended =
		run.endedAt !== undefined && new Date(run.endedAt).getTime() <= moment;
	const lastMoment = playbackMomentsOf(run).at(-1);
	if (ended || (lastMoment !== undefined && moment >= lastMoment)) return run;
	const tasks = run.tasks
		.filter((task) => new Date(task.startedAt).getTime() <= moment)
		.map((task) =>
			task.endedAt && new Date(task.endedAt).getTime() <= moment
				? task
				: { ...task, endedAt: undefined, error: undefined },
		);
	if (tasks.length === 0 && resumedFrom)
		return {
			...run,
			tasks,
			status: "interrupted",
			threadStatus: "interrupted",
			interrupt: resumedFrom,
		};
	return {
		...run,
		tasks,
		status: "running",
		threadStatus: "busy",
		interrupt: undefined,
		error: undefined,
	};
}
