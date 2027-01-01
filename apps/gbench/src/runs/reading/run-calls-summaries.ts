// What a run's calls add up to on the page's poll (field-019#D19, US13): counts, read-from-state, stop and capture
// counts; and, apart, cost and share read. Each takes a read of every call of the run, so a settled run's is kept until
// what it was read from changes, and the poll reads only the runs that moved, the price of none still running.
import type { RunSummary } from "@graph-bench/contracts";
import { CallReading } from "../../calls/reading";
import { CostReading } from "../../cost/reading";
import {
	memoryOf,
	type RecordsReader,
	type RunRow,
} from "../../records/reader";

type RunCallsSummary = Pick<
	RunSummary,
	| "calls"
	| "tools"
	| "readFromState"
	| "stops"
	| "stopsAbnormal"
	| "captureCounts"
>;

/** What a run's price adds up to: priced and read from every call, so the poll leaves it to the run's own answer. */
type RunCostSummary = Pick<RunSummary, "cost" | "readShare">;

/** More runs than a page ever polls (the newest 20, a run's own page): the oldest kept goes first. */
const SUMMARIES_KEPT_MOST = 200;

interface Kept {
	key: string;
	calls?: RunCallsSummary;
	cost?: RunCostSummary;
}

/** Everything the summaries are read from: the run's row, its calls and captured calls, and the price file. */
function keyOf(records: RecordsReader, run: RunRow): string {
	return [
		run.status,
		run.threadStatus ?? "",
		run.endedAt ?? "",
		run.lastEventId ?? "",
		records.calls.changeStampOf(run),
		// L-3: counted as the header's calls are, an entry's run by its entries too: the header moves with the body
		records.captured.countOfRunTree(run.runId),
		CostReading.pricesStamp(records.project.folder),
		// a purged run's number may be given again
		records.forgotten(),
	].join("|");
}

/** The run's kept reading, new when its key moved; the oldest kept goes first past the limit. */
function keptOf(records: RecordsReader, run: RunRow): Kept {
	const all = memoryOf(
		records,
		`run summaries ${records.project.folder}`,
		() => new Map<string, Kept>(),
	);
	const name = `${run.graphId}/${run.name}`;
	const key = keyOf(records, run);
	const held = all.get(name);
	if (held?.key === key) return held;
	const fresh: Kept = { key };
	all.delete(name);
	all.set(name, fresh);
	if (all.size > SUMMARIES_KEPT_MOST)
		all.delete(all.keys().next().value as string);
	return fresh;
}

/** The run's calls summary, read again only when its key moved. */
export function runCallsSummaryOf(
	records: RecordsReader,
	run: RunRow,
): RunCallsSummary {
	const kept = keptOf(records, run);
	kept.calls ??= {
		...CallReading.summary({ records }, run),
		readFromState: CallReading.readFromState({ records }, run),
		...CallReading.stats({ records }, run),
	};
	return kept.calls;
}

/** The run's cost and read share, read again only when its key moved. */
export function runCostSummaryOf(
	records: RecordsReader,
	run: RunRow,
): RunCostSummary {
	const kept = keptOf(records, run);
	if (!kept.cost) {
		const { cost, readShare } = CostReading.ofRun({ records }, run);
		kept.cost = { cost, readShare };
	}
	return kept.cost;
}
