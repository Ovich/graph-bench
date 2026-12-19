// cases (node-replay §3): a case is one recorded node input (node-replay#D4): the state before the node, the node it is
// written as, the run's configurable and start. Hides the checkpoints, tasks and calls it is read from.
// Never imports replay/.
import { createHash } from "node:crypto";
import type { CaseRecord, ExperimentRecord, Records } from "../records";

export { callsOfTask, casesOfRun, parentTaskOf } from "./case-extraction";
export { showCaseAnswer } from "./case-show";
export { casesFromRunsVerb } from "./cases-from-runs";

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
	named: (records: Records, name: string): CaseRecord | undefined =>
		records.cases.get(name),
	tagged: (records: Records, tag: string): CaseRecord[] =>
		records.cases.list(tag),
	/**
	 * The experiment that holds a tag's cases back as its test cases, ended or not: only `confirm` replays them. The newest
	 * one that uses the tag says: cases it tunes on are no test cases any more.
	 */
	heldBackBy: (records: Records, tag: string): ExperimentRecord | undefined => {
		const newest = records.experiments
			.list()
			.find(({ setup: { cases } }) =>
				[cases?.tuning, cases?.test].includes(tag),
			);
		return newest?.setup.cases?.test === tag ? newest : undefined;
	},
};
