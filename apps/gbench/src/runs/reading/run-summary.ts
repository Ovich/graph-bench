// A run as the page's lists say it, and whole but for its calls: its row, where its code was, what it is nested in, and what
// its calls add up to.
import type { RunDetail, RunListing, RunSummary } from "@graph-bench/contracts";
import { CallReading } from "../../calls/reading";
import type {
	RecordsReader,
	RunFacts,
	RunListingRow,
	RunRow,
} from "../../records/reader";
import { NEWEST_RUNS_SIZE } from "./consts";
import { runCallsSummaryOf, runCostSummaryOf } from "./run-calls-summaries";
import { codeOfRun } from "./run-code";
import { nestedInOf, parentCallOf } from "./run-nesting";

const isSettled = (run: RunRow): boolean =>
	run.status !== "pending" && run.status !== "running";

/** The run's summary without its price: what the poll reads, a still-running run's price being left to its own answer. */
function runSummaryOf(records: RecordsReader, run: RunFacts): RunSummary {
	return {
		...codeOfRun(records, run),
		...nestedField(records, run.runId),
		graphId: run.graphId,
		name: run.name,
		address: `gbench://${records.project.name}/${run.graphId}/${run.name}`,
		threadId: run.threadId,
		runId: run.runId,
		status: run.status,
		threadStatus: run.threadStatus,
		...(run.interrupt ? { interrupt: run.interrupt } : {}),
		startedBy: run.startedBy,
		byBench: run.byBench,
		startedAt: run.startedAt,
		endedAt: run.endedAt,
		callsFrom: CallReading.from(run),
		...(run.recording === undefined ? {} : { recording: run.recording }),
		...(run.startedAtNode ? { startedAtNode: run.startedAtNode } : {}),
		...(run.caseName ? { case: run.caseName } : {}),
		...runCallsSummaryOf(records, run),
		// field-019#D19 (b): a settled run's price is kept; a running run's is read on its own answer only
		...(isSettled(run) ? runCostSummaryOf(records, run) : {}),
	};
}

/** The selector's row (recording#D7): stored fields only. */
const listingOf =
	(records: RecordsReader) =>
	(row: RunListingRow): RunListing => ({
		...codeOfRun(records, row),
		graphId: row.graphId,
		name: row.name,
		threadId: row.threadId,
		status: row.status,
		...(row.threadStatus ? { threadStatus: row.threadStatus } : {}),
		...(row.interrupt ? { interrupt: row.interrupt } : {}),
		startedAt: row.startedAt,
		...(row.endedAt ? { endedAt: row.endedAt } : {}),
		...(row.recording === undefined ? {} : { recording: row.recording }),
		byBench: row.byBench,
		startedBy: row.startedBy,
		calls: row.calls,
		...(row.startedAtNode ? { startedAtNode: row.startedAtNode } : {}),
		...nestedField(records, row.runId),
	});

/** T127 (V2-6): where an app or seeded run is nested, the one origin the CLI's show says; none for any other run. */
function nestedField(
	records: RecordsReader,
	runId: string,
): Pick<RunListing, "nestedIn"> {
	const nestedIn = nestedInOf(records, runId);
	return nestedIn ? { nestedIn } : {};
}

/** The newest runs as the selector lists them, from stored rows; nothing computed per run. */
export const runsListed = (records: RecordsReader): RunListing[] =>
	records.runs.listings({ limit: NEWEST_RUNS_SIZE }).map(listingOf(records));

/** The newest runs, a graph's own when it is named, each summed. */
export const runsSummed = (
	records: RecordsReader,
	graphId?: string,
): RunSummary[] =>
	records.runs
		.heads({ graphId, limit: NEWEST_RUNS_SIZE })
		.map((run) => runSummaryOf(records, run));

/** One run whole, but for its calls; undefined when there is none of that name. */
export function runDetailOf(
	records: RecordsReader,
	{ graphId, name }: { graphId: string; name: string },
): RunDetail | undefined {
	const run = records.runs.get({ graphId, name });
	if (!run) return undefined;
	const summary = runSummaryOf(records, run);
	// L-6: the detail names the parent's call made in the run, which the run's header leads back to
	const call = summary.nestedIn && parentCallOf(records, run.runId);
	return {
		...summary,
		...(summary.nestedIn && call
			? { nestedIn: { ...summary.nestedIn, call } }
			: {}),
		...runCostSummaryOf(records, run),
		tasks: records.tasks.list(run),
		checkpoints: records.checkpoints.list(run),
		interrupt: run.interrupt,
		error:
			run.status === "error"
				? (CallReading.apiError(records, run) ?? run.error)
				: run.error,
		values: run.values,
		worktree: run.worktree,
		commit: run.commit,
	};
}
