// What the cases of an experiment count as: those of one thread, or of one input, are one.
import { createHash } from "node:crypto";
import type { CaseRecord } from "../../records/reader";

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
		return `${graph}/${node}/${createHash("sha256")
			.update(asked)
			.update(JSON.stringify([found.seed, found.threadBefore?.values]))
			.digest("hex")}`;
	return `${graph}/${node}/${createHash("sha256").update(asked).digest("hex")}`;
}

/** The conversation a case was recorded in: its group (a person, a source; T14), else its thread, else its run alone. */
export const conversationOf = ({
	group,
	thread,
	graph,
	sourceRun,
}: CaseRecord): string => group || thread || `${graph}/${sourceRun}`;

/** The group of each thread, by its thread: the first its turns name, in the order they were said. A tag joins the threads of
 * one person or source (T14) and never splits one: a thread is one person's, whichever of its turns are tagged. */
function groupsByThread(cases: readonly CaseRecord[]): Map<string, string> {
	const groups = new Map<string, string>();
	for (const { thread, group } of cases.toSorted((one, other) =>
		one.startedAt.localeCompare(other.startedAt),
	))
		if (thread && group && !groups.has(thread)) groups.set(thread, group);
	return groups;
}

/**
 * What each case counts as, by name: cases of one thread, the turns of one conversation, or of one recorded input are
 * not independent and count as one, joined through either. A run with no thread stands for itself.
 */
export function threadsOf(cases: readonly CaseRecord[]): Map<string, string> {
	const groups = groupsByThread(cases);
	return conversationsJoined(
		cases.map((each) => ({
			name: each.name,
			conversation: groups.get(each.thread ?? "") ?? conversationOf(each),
			// a whole graph's case is its conversation alone, its root's thread (T131 reopened): never joined by its input
			...(each.seed ? {} : { input: inputOf(each) }),
		})),
	);
}

/** The same, of cases known by their conversation and by what their input is told from the others by. */
export function conversationsJoined(
	cases: readonly { name: string; conversation: string; input?: string }[],
): Map<string, string> {
	const keys = new Map(cases.map((each) => [each.name, each.conversation]));
	for (const same of Map.groupBy(
		cases.filter(({ input }) => input !== undefined),
		({ input }) => input,
	).values()) {
		const joined = new Set(same.map(({ name }) => keys.get(name)));
		const [kept = ""] = joined;
		if (joined.size > 1)
			for (const [name, key] of keys) if (joined.has(key)) keys.set(name, kept);
	}
	return keys;
}
