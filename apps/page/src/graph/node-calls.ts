// Each node's model calls and tokens, from the run's calls rows (calls#D36, prototype v17 a-run): "<n> calls · <tok> tok".
import { type CallRow, isModelCall } from "@graph-bench/contracts";

export interface NodeCalls {
	calls: number;
	/** In + out as reported (calls#D15), no cache split. */
	tokens: number;
}

/** Keyed by the drawing's node id: the call's node path joined by `:`, as the graph draws a subgraph's node. */
export function nodeCallsOf(rows: CallRow[]): Map<string, NodeCalls> {
	const byNode = new Map<string, NodeCalls>();
	for (const row of rows.filter(isModelCall)) {
		const id = (row.path.length > 0 ? row.path : [row.node]).join(":");
		const held = byNode.get(id) ?? { calls: 0, tokens: 0 };
		byNode.set(id, {
			calls: held.calls + 1,
			tokens: held.tokens + (row.inputTokens ?? 0) + (row.outputTokens ?? 0),
		});
	}
	return byNode;
}

export const nodeCallsWords = (counts: NodeCalls): string =>
	`${counts.calls} ${counts.calls === 1 ? "call" : "calls"} · ${counts.tokens.toLocaleString()} tok`;
