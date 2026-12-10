// What a run's calls add up to on the page's poll (field-019#D19, US13): counts, read-from-state, cost and share read,
// stop and capture counts. Each takes a read of every call of the run, so a settled run's is kept until what it was
// read from changes, and the poll reads only the runs that moved.
import type { RunSummary } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { Cost } from "../cost";
import type { Records, RunRow } from "../records";

export type RunCallsSummary = Pick<
	RunSummary,
	| "calls"
	| "tools"
	| "readFromState"
	| "cost"
	| "readShare"
	| "stops"
	| "stopsAbnormal"
	| "captureCounts"
>;

/** More runs than a page ever polls (the newest 20, a run's own page): the oldest kept goes first. */
const SUMMARIES_KEPT_MOST = 200;

const keptByRecords = new WeakMap<
	Records,
	Map<string, { key: string; summary: RunCallsSummary }>
>();

/** Everything the summary is read from: the run's row, its calls and captured calls, and the price file. */
function keyOf(records: Records, run: RunRow): string {
	return [
		run.status,
		run.threadStatus ?? "",
		run.endedAt ?? "",
		run.lastEventId ?? "",
		records.calls.changeStampOf(run),
		records.captured.countOfRun(run.runId),
		Cost.pricesStamp(records.project.folder),
	].join("|");
}

function summaryOf(records: Records, run: RunRow): RunCallsSummary {
	const cost = Cost.ofRun({ records }, run);
	return {
		...Calls.summary({ records }, run),
		readFromState: Calls.readFromState({ records }, run),
		cost: cost.cost,
		readShare: cost.readShare,
		...Calls.stats({ records }, run),
	};
}

/** The run's calls summary, read again only when its key moved. */
export function runCallsSummaryOf(
	records: Records,
	run: RunRow,
): RunCallsSummary {
	let kept = keptByRecords.get(records);
	if (!kept) {
		kept = new Map();
		keptByRecords.set(records, kept);
	}
	const name = `${run.graphId}/${run.name}`;
	const key = keyOf(records, run);
	const held = kept.get(name);
	if (held?.key === key) return held.summary;
	const summary = summaryOf(records, run);
	kept.delete(name);
	kept.set(name, { key, summary });
	if (kept.size > SUMMARIES_KEPT_MOST)
		kept.delete(kept.keys().next().value as string);
	return summary;
}
