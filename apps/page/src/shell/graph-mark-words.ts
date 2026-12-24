// A graph's mark and its words, one rule for its rail row, the graphs tooltip and the switcher (V3-1, T126 V2-17).
import type {
	ActivityMark,
	GraphMark,
	GraphState,
	InstanceState,
} from "@graph-bench/contracts";

const MARK_WORDS: Record<GraphMark, string> = {
	failed: "last run failed",
	interrupted: "waiting",
	running: "running",
	new: "new",
};

/**
 * A graph's mark, the strongest: a thread that waits for a person, a run going now, then its last finished run failed, as
 * its runs say, till one succeeds (F17); else what Activity marks. Its server's silence is the server's to say, never the graph's mark.
 */
export const graphMarkOf = (
	graph: Pick<GraphState, "graph_id" | "lastRunFailed">,
	marks: Record<string, ActivityMark>,
): GraphMark | undefined => {
	const marked = marks[graph.graph_id];
	const isGoingOn = marked === "interrupted" || marked === "running";
	return graph.lastRunFailed && !isGoingOn ? "failed" : marked;
};

/** The graphs the CLI says their servers do not serve now, from each server's `not served now: a, b (<url>)` line. */
export function notServedGraphsOf(state: InstanceState | null): Set<string> {
	return new Set(
		Object.values(state?.status?.servers ?? {}).flatMap(
			({ notServed }) =>
				/^not served now: (.*) \(/.exec(notServed ?? "")?.[1]?.split(", ") ??
				[],
		),
	);
}

/** What a graph's mark says, and "not served now" beside it while its server answers without listing it (IS-3). */
export const graphMarkWordsOf = (
	mark: GraphMark,
	graph: Pick<GraphState, "name">,
	notServed: Set<string>,
): string =>
	`${MARK_WORDS[mark]}${notServed.has(graph.name) ? " · not served now" : ""}`;
