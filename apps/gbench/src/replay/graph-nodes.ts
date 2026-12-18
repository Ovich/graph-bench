// The nodes a rubric may name (NEW-2): the graph as the pinned original serves it, when its server is up; else the nodes
// that ran in the cases' recorded runs. Read at the rubric step, never serving a version for it.
import { AgentServer } from "@graph-bench/langgraph";
import { processIsAlive } from "../lib/process-alive";
import type { CaseRecord, Records } from "../records";

/** How long the rubric step waits on the original's server for its drawing. */
const DRAWING_READ_MS = 5_000;

export interface GraphNodes {
	graph: string;
	nodes: string[];
	/** Where the names come from, as a fault says it. */
	from: string;
}

const isEdgeMark = (id: string) => id === "__start__" || id === "__end__";

/** A subgraph's node drawn as `<parent>:<node>`: named either way. */
const namesOf = (ids: string[]): string[] => [
	...new Set(
		ids
			.filter((id) => !isEdgeMark(id))
			.flatMap((id) =>
				id.includes(":") ? [id, id.split(":").pop() as string] : [id],
			),
	),
];

async function servedNodes(
	records: Records,
	graph: string,
): Promise<string[] | undefined> {
	const original = records.versions.list().find((each) => each.original);
	if (!original?.port || !original.pid || !processIsAlive(original.pid))
		return undefined;
	try {
		const connected = await AgentServer.connect(
			`http://localhost:${original.port}`,
			{ timeoutMs: DRAWING_READ_MS },
		);
		if (!connected.ok) return undefined;
		const served = (await connected.graphs()).find(
			(each) => each.graph_id === graph,
		);
		if (!served) return undefined;
		const drawing = await AgentServer.graph(
			{ url: `http://localhost:${original.port}`, headers: {} },
			served.assistant_id,
			{ xray: true },
		);
		return namesOf(drawing.nodes.map((each) => each.id));
	} catch {
		return undefined;
	}
}

function recordedNodes(records: Records, cases: CaseRecord[]): string[] {
	return namesOf([
		...cases.map((each) => each.node),
		...cases.flatMap((each) =>
			records.tasks
				.list({ graphId: each.graph, name: each.sourceRun })
				.map((task) => task.node),
		),
	]);
}

/** The cases' graph and its nodes; undefined when there are no cases to say which graph. */
export async function graphNodesOf(
	records: Records,
	cases: CaseRecord[],
): Promise<GraphNodes | undefined> {
	const graph = cases[0]?.graph;
	if (!graph) return undefined;
	const served = await servedNodes(records, graph);
	return served
		? { graph, nodes: served, from: "as the original serves it" }
		: {
				graph,
				nodes: recordedNodes(records, cases),
				from: "as recorded in the cases' runs",
			};
}
