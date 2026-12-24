// How a sample's run reaches the case's node once its state is written (node-replay#D5; NEW-12). The state write comes
// first: the graph's own edges then run the node, as the recorded run did. A node routed by `Command(goto=…)` has no edge
// from the node the state is written as, so nothing runs next: the run then starts as `Command(goto=<node>)` on that same
// written thread, its values kept as written (an `update` with them would add a reducer's list twice, and the JS server
// drops its keys). Neither reaching the node: refused, both named.
import type { CaseRecord } from "../records";
import { ReplayEnded } from "./replay-ended";

/** The run's start on the written thread: no input when the edges reach the node, else a goto to it; a whole graph's
 * case, its input on a new thread. */
export type ReplayStart = { input: unknown } | { command: { goto: string } };

/**
 * The start for `found` on a thread whose top-level state was written as its predecessor and now runs `next`; a nested
 * case's node is its parent's subgraph node, reached only by the edges (its subgraph's state is written under the task
 * they leave pending).
 */
export function replayStartOf(
	found: CaseRecord,
	next: string[],
	versionName: string,
): ReplayStart {
	const top = found.parent ?? found;
	if (next.length === 1 && next[0] === top.node) return { input: null };
	if (!next.length && !found.parent) return { command: { goto: found.node } };
	const byState = `written as ${top.asNode}, ${found.graph} on ${versionName} runs next ${next.join(", ") || "nothing"}, not ${top.node}`;
	const byGoto = found.parent
		? `a goto reaches no step inside the subgraph ${found.parent.node}`
		: `a goto to ${found.node} would run ${next.join(", ")} with it`;
	throw new ReplayEnded(
		{ kind: "refused" },
		`not replayable: ${byState}; ${byGoto}`,
	);
}
