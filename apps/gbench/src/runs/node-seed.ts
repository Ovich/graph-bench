// run-node#1247: the thread a `run --node` starts on, seeded so only the node runs.
import { EXIT } from "@graph-bench/contracts";
import {
	AgentServer,
	type ServerConnection,
	ServerRefused,
	seedCandidatesOf,
	Threads,
} from "@graph-bench/langgraph";
import { subgraphHint } from "./node-hint";
import { RunStartFailed } from "./run-start-failed";

/** run-node#1247: `run --node`: the node, the seed written before it, and whether the graph runs on after it. */
export interface NodeStart {
	name: string;
	seed?: unknown;
	continue?: boolean;
}

/**
 * run-node#1247: a thread where only the node will run: the node checked against the drawing, then, per candidate
 * (sinks, then nodes that can end the graph), `{}` written "as" `__start__` and the seed "as" the candidate, until one
 * leaves nothing to run next.
 */
export async function seededThreadOf(
	server: ServerConnection,
	graphId: string,
	node: NodeStart,
): Promise<{ threadId: string; asNode: string }> {
	const { nodes, candidates } = seedCandidatesOf(
		await AgentServer.graph(server, graphId),
	);
	if (!nodes.includes(node.name)) {
		const inner = (
			await AgentServer.graph(server, graphId, { xray: true })
		).nodes
			.map((each) => each.id)
			.find((id) => id === node.name || id.endsWith(`:${node.name}`));
		const parent = inner?.split(":")[0];
		throw new RunStartFailed(
			parent && inner?.includes(":")
				? `${node.name} is inside the subgraph ${parent}; --node takes a top-level node: ${nodes.join(", ")}\n${subgraphHint(inner)}`
				: `no node ${node.name} in ${graphId}; its nodes: ${nodes.join(", ")}`,
			EXIT.refused,
		);
	}
	for (const asNode of candidates) {
		const thread = await Threads.create(server, { graph_id: graphId });
		try {
			// the double seed: START consumed first (else the Python server runs it with the goto), the seed written once
			await Threads.writeState(server, thread.thread_id, {
				values: {},
				asNode: "__start__",
			});
			await Threads.writeState(server, thread.thread_id, {
				values: node.seed ?? {},
				asNode,
			});
			if ((await Threads.state(server, thread.thread_id)).next.length === 0)
				return { threadId: thread.thread_id, asNode };
		} catch (error) {
			// a router that cannot read this seed: the next candidate
			if (!(error instanceof ServerRefused)) throw error;
		}
	}
	throw new RunStartFailed(
		`--node needs the seed to end the graph: the thread is written "as" a node after which nothing runs (a node leading only to the end, or a router that ends on this state); none of ${candidates.join(", ") || "its nodes"} did. Give a --state-file that ends the graph.`,
		EXIT.refused,
	);
}
