// Each node's model calls and tokens, from the run's calls rows (calls#D36): what the graph's node cards read, decided here, not in graph/ (c1-F17).
import { type CallRow, isModelCall } from "@graph-bench/contracts";

export interface NodeCalls {
	calls: number;
	/** In + out as reported (calls#D15), no cache split. */
	tokens: number;
	/** What the calls took, added up; absent when the time of one is not known. */
	ms?: number;
	/** When the first was sent; none where no time was kept. */
	startMs?: number;
}

/** Keyed by the drawing's node id: the call's node path joined by `:`, as the graph draws a subgraph's node. */
export function nodeCallsOf(rows: CallRow[]): Map<string, NodeCalls> {
	const byNode = new Map<string, NodeCalls>();
	for (const row of rows.filter(isModelCall)) {
		const id = (row.path.length > 0 ? row.path : [row.node]).join(":");
		const held = byNode.get(id) ?? { calls: 0, tokens: 0, ms: 0 };
		byNode.set(id, {
			calls: held.calls + 1,
			tokens: held.tokens + (row.inputTokens ?? 0) + (row.outputTokens ?? 0),
			// the rows are in the order sent
			startMs:
				held.startMs ?? (row.sentAt ? Date.parse(row.sentAt) : undefined),
			ms:
				held.ms === undefined || row.tookMs === undefined
					? undefined
					: held.ms + row.tookMs,
		});
	}
	return byNode;
}
