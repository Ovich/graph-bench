// The way to a node inside a subgraph (exp-reading-3#1253): serve the subgraph as its own graph, then start at the
// node in it. Checked in use: the field project served `draft_phase` alone and ran `run draft_phase`.
export function subgraphHint(nodeId: string): string {
	const [parent, ...rest] = nodeId.split(":");
	return `hint: serve the subgraph ${parent} as its own graph in langgraph.json, then run ${parent} --node ${rest.join(":")}`;
}
