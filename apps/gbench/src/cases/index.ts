// cases (node-replay §3): a case is one recorded node input (node-replay#D4): the state before the node, the node it is
// written as, the run's configurable and start. Hides the checkpoints, tasks and calls it is read from.
// Never imports replay/.
import { createHash } from "node:crypto";
import type { CaseRecord, Records } from "../records";

export { callsOfTask, casesOfRun, parentTaskOf } from "./case-extraction";
export { type RecordedCases, recordedCases } from "./recorded-cases";

const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;
/** What the server puts beside a run's own config. */
const SERVER_KEYS =
	/^(__|langgraph|checkpoint|x-|(thread|run|assistant|graph)_id$)/;

/** What the node was asked, whenever and under whatever tag it was recorded: its state and config but for the ids a run is given. */
function inputOf(found: CaseRecord): string {
	const { graph, node, input } = found;
	// an empty state says nothing of what was asked
	if (!input || JSON.stringify(input) === "{}")
		return `${graph}/${found.sourceRun}/${found.taskId}`;
	const config = Object.entries(found.configurable).filter(
		([key]) => !SERVER_KEYS.test(key),
	);
	const asked = JSON.stringify([input, config]).replace(UUID, "");
	return `${graph}/${node}/${createHash("sha256").update(asked).digest("hex")}`;
}

/**
 * What each case counts as, by name: cases of one thread, the turns of one conversation, or of one recorded input are
 * not independent and count as one, joined through either. A run with no thread stands for itself.
 */
function threadsOf(cases: readonly CaseRecord[]): Map<string, string> {
	const keys = new Map(
		cases.map(({ name, graph, thread, sourceRun }) => [
			name,
			thread ?? `${graph}/${sourceRun}`,
		]),
	);
	for (const same of Map.groupBy(cases, inputOf).values()) {
		const joined = new Set(same.map(({ name }) => keys.get(name)));
		const [kept = ""] = joined;
		if (joined.size > 1)
			for (const [name, key] of keys) if (joined.has(key)) keys.set(name, kept);
	}
	return keys;
}

export const Cases = {
	inputOf,
	threadsOf,
	/** How many cases, and how many a verdict counts them as. */
	countedOf: (cases: readonly CaseRecord[]) => ({
		count: cases.length,
		threads: new Set(threadsOf(cases).values()).size,
	}),
	/** A set of an experiment's cases: those named, or, from before its file, those of a tag. */
	inSet: (
		records: Records,
		set: string | readonly string[] | undefined,
	): CaseRecord[] =>
		typeof set === "string"
			? records.cases.list(set)
			: (set ?? []).flatMap((name) => records.cases.get(name) ?? []),
};
