// What a case counts as (node-replay §3, T14, T131): the turns of one conversation, or the cases of one recorded input,
// count as one; a group (a person, a source) before a thread.
import { createHash } from "node:crypto";
import type { CaseRecord } from "../records";

const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;
/** What the server puts beside a run's own config. */
const SERVER_KEYS =
	/^(__|langgraph|checkpoint|x-|(thread|run|assistant|graph)_id$)/;

/** What the node was asked, whenever and under whatever tag it was recorded: its state and config but for the ids a run is given. */
export function inputOf(found: CaseRecord): string {
	const { graph, node, input } = found;
	// an empty state says nothing of what was asked
	if (!input || JSON.stringify(input) === "{}")
		return `${graph}/${found.sourceRun}/${found.taskId}`;
	const config = Object.entries(found.configurable).filter(
		([key]) => !SERVER_KEYS.test(key),
	);
	// a whole graph's case is its input on its seed (T89): the same input on another seed is another question (T131: an app's
	// conversations, each its own items, its ids in the input taken as a run's)
	const asked = JSON.stringify([input, config]).replace(UUID, "");
	if (found.seed)
		return `${graph}/${node}/${createHash("sha256").update(asked).update(JSON.stringify(found.seed)).digest("hex")}`;
	return `${graph}/${node}/${createHash("sha256").update(asked).digest("hex")}`;
}

/**
 * What each case counts as, by name: cases of one thread, the turns of one conversation, or of one recorded input are
 * not independent and count as one, joined through either. A run with no thread stands for itself.
 */
export function threadsOf(cases: readonly CaseRecord[]): Map<string, string> {
	// T14: a group (a person, a source) is the unit before a thread
	const keys = new Map(
		cases.map(({ name, graph, thread, sourceRun, group }) => [
			name,
			group ? `group:${group}` : (thread ?? `${graph}/${sourceRun}`),
		]),
	);
	// a whole graph's case is its conversation alone, its root's thread (T131 reopened): never joined by its input
	for (const same of Map.groupBy(
		cases.filter((each) => !each.seed),
		inputOf,
	).values()) {
		const joined = new Set(same.map(({ name }) => keys.get(name)));
		const [kept = ""] = joined;
		if (joined.size > 1)
			for (const [name, key] of keys) if (joined.has(key)) keys.set(name, kept);
	}
	return keys;
}
