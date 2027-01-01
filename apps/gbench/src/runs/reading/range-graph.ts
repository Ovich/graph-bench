// What a range's runs of a graph recorded of each of its nodes: its tasks, its model calls and its store operations, by
// the id the drawing gives the node. Of a run with no task kept nothing is known of a node it
// does not name.
import {
	type CallRow,
	type DollarsByKind,
	isModelCall,
	type RangeGraphNode,
	type RangeGraphSum,
} from "@graph-bench/contracts";
import type { RecordsReader, RunFacts } from "../../records/reader";

type RunNode = Omit<RangeGraphNode, "runs" | "failed" | "untimed"> & {
	failed: boolean;
};

/** One run of a graph, as its nodes tell it. */
export interface GraphRun {
	graphId: string;
	startedAt: string;
	/** Another graph's run called it. */
	isCalled: boolean;
	hasTasks: boolean;
	nodes: RunNode[];
}

const add = (one: number | null, other: number | null | undefined) =>
	typeof other === "number" ? (one ?? 0) + other : one;

const addDollars = (one: DollarsByKind | undefined, other: DollarsByKind) => ({
	read: (one?.read ?? 0) + other.read,
	written: (one?.written ?? 0) + other.written,
	plain: (one?.plain ?? 0) + other.plain,
	output: (one?.output ?? 0) + other.output,
});

/** Each node's record, made when first asked. */
function byNode<Node>(make: (node: string) => Node) {
	const nodes = new Map<string, Node>();
	const of = (id: string): Node => {
		const node = nodes.get(id) ?? make(id);
		nodes.set(id, node);
		return node;
	};
	return { nodes, of };
}

/** `research:think`, as the drawing names a subgraph's node. */
const idOf = (namespace: string, node: string) =>
	[...namespace.split("|").map((part) => part.split(":")[0]), node]
		.filter(Boolean)
		.join(":");

/** What one run recorded of its nodes; `rows`, the calls it made itself. */
export function graphRunOf(
	records: RecordsReader,
	run: RunFacts,
	rows: CallRow[],
	isCalled: boolean,
): GraphRun {
	const { nodes, of } = byNode(
		(node): RunNode => ({
			node,
			failed: false,
			calls: 0,
			ms: null,
			cost: null,
			storeOps: 0,
			writes: 0,
		}),
	);
	const tasks = records.tasks.list(run);
	const timed = new Set<string>();
	for (const task of tasks) {
		const node = of(idOf(task.namespace, task.node));
		node.failed ||= task.error !== undefined;
		// the time of a step several shared is none of them's
		if (!task.endedAt || task.isStepTime) continue;
		timed.add(node.node);
		node.ms = add(
			node.ms,
			Date.parse(task.endedAt) - Date.parse(task.startedAt),
		);
	}
	for (const row of rows.filter(isModelCall)) {
		const node = of((row.path.length ? row.path : [row.node]).join(":"));
		node.calls++;
		node.cost = add(node.cost, row.cost);
		if (row.dollars) node.dollars = addDollars(node.dollars, row.dollars);
		if (!timed.has(node.node)) node.ms = add(node.ms, row.tookMs);
	}
	for (const made of records.range.writesByNode(run)) {
		const id = idOf(made.namespace, made.node);
		// a store operation names its node alone: the one inside a subgraph of that name, where only one is
		const inside = [...nodes.keys()].filter((each) => each.endsWith(`:${id}`));
		const node = of(
			nodes.has(id) || inside.length !== 1 ? id : (inside[0] as string),
		);
		node.writes += made.writes;
		node.storeOps += made.storeOps;
	}
	// a subgraph only its nodes tell of was at work too: its figures are theirs, never counted twice
	for (const id of [...nodes.keys()])
		for (let at = id.lastIndexOf(":"); at > 0; at = id.lastIndexOf(":", at - 1))
			of(id.slice(0, at));
	return {
		graphId: run.graphId,
		startedAt: run.startedAt,
		isCalled,
		hasTasks: tasks.length > 0,
		nodes: [...nodes.values()],
	};
}

/** The graphs of the range, the outermost before the called, the most used first. */
export function graphSumsOf(
	{ structures }: RecordsReader,
	runs: GraphRun[],
): RangeGraphSum[] {
	return [...Map.groupBy(runs, ({ graphId }) => graphId)]
		.map(([graphId, its]): RangeGraphSum => {
			const { nodes, of } = byNode(
				(node): RangeGraphNode => ({
					node,
					runs: 0,
					failed: 0,
					calls: 0,
					ms: null,
					untimed: 0,
					cost: null,
					storeOps: 0,
					writes: 0,
				}),
			);
			for (const each of its.flatMap((run) => run.nodes)) {
				const sum = of(each.node);
				sum.runs++;
				sum.failed += each.failed ? 1 : 0;
				sum.calls += each.calls;
				sum.ms = add(sum.ms, each.ms);
				sum.untimed += each.ms === null ? 1 : 0;
				sum.cost = add(sum.cost, each.cost);
				if (each.dollars) sum.dollars = addDollars(sum.dollars, each.dollars);
				sum.storeOps += each.storeOps;
				sum.writes += each.writes;
			}
			const starts = its.map(({ startedAt }) => startedAt).sort();
			return {
				graphId,
				runs: its.length,
				withTasks: its.filter(({ hasTasks }) => hasTasks).length,
				calledOnly: its.every(({ isCalled }) => isCalled),
				nodes: [...nodes.values()],
				// between its first run and its last: before and after, no run of the range had another
				definitionChanged: structures.changesOf(
					graphId,
					starts[0] ?? "",
					starts.at(-1) ?? "",
				),
			};
		})
		.sort(
			(a, b) =>
				Number(a.calledOnly) - Number(b.calledOnly) ||
				b.runs - a.runs ||
				a.graphId.localeCompare(b.graphId),
		);
}
