// The run drawn on its graph (see-graph#D26): `/graph?xray=1`'s nodes, grouped by subgraph, each lit by the run's tasks.
import {
	type RunDetail,
	type RunInterrupt,
	type RunTask,
	resumeLineOf,
} from "@graph-bench/contracts";
import { taskNodeOf } from "../calls";
import type { GraphXray } from "./use-graph-view";

/** `/assistants/{id}/graph?xray=1` as the server sends it. */
export interface ServedGraph {
	nodes: Array<{ id: string; type?: string; data?: unknown }>;
	edges: Array<{ source: string; target: string; conditional?: boolean }>;
}

/** `waiting` is a static interrupt: held before the node runs, told apart from a node that ran into `interrupt()` (v2-F10). */
type NodeRunState = "ran" | "running" | "interrupted" | "waiting" | "failed";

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

/** The node a task lights when its row is hovered: its own, or for a task inside a subgraph the node holding the subgraph. */
export function highlightedNodeOf(
	task: Pick<RunTask, "namespace" | "node">,
): string {
	return taskNodeOf(task).split(":")[0] ?? task.node;
}

function stateOf(
	tasks: RunTask[],
	run: RunDetail,
	drawingId: string,
): NodeRunState | undefined {
	const own = tasks.filter((task) => taskNodeOf(task) === drawingId);
	if (run.interrupt?.node === drawingId && run.status !== "running")
		return interruptStateOf(run.interrupt.kind);
	if (own.length === 0) return undefined;
	if (own.some((task) => task.error)) return "failed";
	if (own.some((task) => task.endedAt === undefined))
		return run.status === "running" || run.status === "pending"
			? "running"
			: "ran";
	return "ran";
}

/** The subgraph boxes: prefixes of `a:b` ids, and compiled graphs the server did not expand. */
function subgraphIdsOf(served: ServedGraph): Set<string> {
	const groups = new Set<string>();
	for (const node of served.nodes) {
		const [first, ...rest] = node.id.split(":");
		if (rest.length > 0 && first) groups.add(first);
		if (isCompiledGraph(node)) groups.add(node.id);
	}
	return groups;
}

/** Today's served nodes, plus a box for each group named only by its children's prefix. */
function servedNodesOf(served: ServedGraph, groups: Set<string>): DrawnNode[] {
	const servedIds = new Set(served.nodes.map((node) => node.id));
	const nodes: DrawnNode[] = served.nodes.map((node) => {
		const parts = node.id.split(":");
		return {
			id: node.id,
			label: parts[parts.length - 1] ?? node.id,
			parent: parts.length > 1 ? parts[0] : undefined,
			isSubgraph: groups.has(node.id),
			isTerminal: isTerminal(node.id),
			fromRun: false,
		};
	});
	for (const group of groups)
		if (!servedIds.has(group))
			nodes.push({
				id: group,
				label: group,
				isSubgraph: true,
				isTerminal: false,
				fromRun: false,
			});
	return nodes;
}

/** The run's nodes today's structure lacks: inside a known box they are drawn from the run, inside a node the structure keeps whole they are that node's own; elsewhere they are stale (PD75). */
function runOnlyNodes(
	served: ServedGraph,
	groups: Set<string>,
	run: RunDetail,
): { drawn: DrawnNode[]; stale: string[] } {
	const servedIds = new Set(served.nodes.map((node) => node.id));
	const drawn: DrawnNode[] = [];
	const stale: string[] = [];
	for (const id of new Set(run.tasks.map(taskNodeOf))) {
		if (servedIds.has(id) || groups.has(id)) continue;
		const parent = id.split(":").slice(0, -1).join(":");
		// What ran inside a subgraph's node the structure does not expand (xray 0, or a subgraph the server keeps whole at
		// xray 1) is the subgraph's own, never a stale structure: there is nothing to restart for.
		const insideServedNode =
			parent !== "" && servedIds.has(id.split(":")[0] ?? "");
		if (insideServedNode && !groups.has(parent)) continue;
		if (parent && groups.has(parent))
			drawn.push({
				id,
				label: id.split(":").pop() ?? id,
				parent,
				isSubgraph: false,
				isTerminal: false,
				fromRun: true,
			});
		else stale.push(id);
	}
	return { drawn, stale };
}

/**
 * The nodes a run's count is made of: each leaf, and a subgraph's box where it holds no node drawn, or where the box
 * itself ran and nothing inside it was recorded (an outside run keeps its root nodes only), so it is counted as the CLI counts it.
 */
/** The nodes that ran: those with a task recorded, and those that made a call, an app run's having no task (T127). */
export const ranNodesOf = (
	busy: ReadonlyMap<string, unknown>,
	nodeCalls: ReadonlyMap<string, unknown>,
): Set<string> => new Set([...busy.keys(), ...nodeCalls.keys()]);

export function countedNodesOf<
	N extends {
		id: string;
		parent?: string;
		isSubgraph: boolean;
		isTerminal: boolean;
	},
>(nodes: N[], ran: { has(id: string): boolean }): N[] {
	const innerRan = (box: N) =>
		nodes.some((node) => node.parent === box.id && ran.has(node.id));
	const hasInner = (box: N) => nodes.some((node) => node.parent === box.id);
	const boxAloneRan = (box: N) => ran.has(box.id) && !innerRan(box);
	return nodes.filter((node) =>
		node.isTerminal
			? false
			: node.isSubgraph
				? !hasInner(node) || boxAloneRan(node)
				: !nodes.some((box) => box.id === node.parent && boxAloneRan(box)),
	);
}

/** The picture at `xray` 1 draws each subgraph as a box holding its nodes, at 0 as one node (calls#D36). */
export function pictureOf(
	served: ServedGraph,
	run?: RunDetail,
	xray: GraphXray = 1,
): GraphPicture {
	const groups = xray === 1 ? subgraphIdsOf(served) : new Set<string>();
	const fromRun = run
		? runOnlyNodes(served, groups, run)
		: { drawn: [], stale: [] };
	const nodes = [...servedNodesOf(served, groups), ...fromRun.drawn].map(
		(node) => ({
			...node,
			state:
				run && !node.isTerminal ? stateOf(run.tasks, run, node.id) : undefined,
		}),
	);
	const edges = served.edges.map((edge) => ({
		source: edge.source,
		target: edge.target,
		conditional: edge.conditional === true,
	}));
	return { nodes, edges, stale: fromRun.stale };
}

/** The line that resumes a run's interrupt (see-graph#D15, #D40 (5)), the CLI's own (c1-F3). */
export function runResumeLineOf(run: RunDetail): string | undefined {
	return run.interrupt
		? resumeLineOf(`${run.graphId}/thread:${run.threadId}`, run.interrupt)
		: undefined;
}

/** A node's state at its interrupt, by the interrupt's kind (c1-F3): `waiting` before a static one, `interrupted` in a dynamic one. */
function interruptStateOf(kind: RunInterrupt["kind"]): NodeRunState {
	switch (kind) {
		case "static":
			return "waiting";
		case "dynamic":
			return "interrupted";
		default: {
			const unknownKind: never = kind;
			throw new Error(
				`an interrupt of an unknown kind: ${String(unknownKind)}`,
			);
		}
	}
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
