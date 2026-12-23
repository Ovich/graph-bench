// A graph's mark in words, one rule for its rail row and the graphs tooltip (V3-1, T126 V2-17): the mark's cause read
// from the graph's serving state, as the CLI says it, so a graph up beside a CLI `up` is never said "down".
import type {
	GraphMark,
	GraphState,
	InstanceState,
	MarkCause,
} from "@graph-bench/contracts";

/** A down mark its server's silence set, in words (V5-3, V3-13). */
const SERVER_SILENT_WORDS = "its server did not answer";

const MARK_WORDS_WHILE_SERVED: Record<GraphMark, string> = {
	// a served graph's down mark is its last run's error (see-graph#D28): the server answers
	down: "last run failed",
	interrupted: "waiting",
	running: "running",
	new: "new",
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

/**
 * What a graph's mark says: "not served now" while its server answers without listing it; its server's silence while
 * that server is down, never "not served" (IS-3); else the mark's own cause.
 */
export function graphMarkWordsOf(
	mark: GraphMark,
	graph: Pick<GraphState, "name" | "state" | "runCount">,
	notServed: Set<string>,
	/** The cause the row that set the mark named (V3-13): its server's silence is said so, whatever the state read last. */
	markCause?: MarkCause,
): string {
	if (notServed.has(graph.name)) return "not served now";
	const isServerAnswering =
		graph.state === undefined ||
		graph.state === "up" ||
		graph.state === "reloading";
	if (!isServerAnswering) return SERVER_SILENT_WORDS;
	// V5-3: a graph with no run has no failed run: its down mark is its server's silence (D12); V3-13: so is one its
	// silence set, the graph's runs whatever they were
	if (
		mark === "down" &&
		(graph.runCount === 0 || markCause === "server-silent")
	)
		return SERVER_SILENT_WORDS;
	return MARK_WORDS_WHILE_SERVED[mark];
}
