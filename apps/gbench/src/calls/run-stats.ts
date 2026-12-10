// What a run's model calls add up to, served beside the run's rows so the CLI and the page read the same counts
// (field-019#D14): stop reasons per node, which are abnormal, and how exact the calls are.
import type { CallRow, RunSummary } from "@graph-bench/contracts";
import { captureCountsOf } from "./capture-counts";
import { stopsAbnormalOf, stopsOf } from "./stop-reasons";

export type RunStats = Required<
	Pick<RunSummary, "stops" | "stopsAbnormal" | "captureCounts">
>;

export function runStatsOf(rows: CallRow[]): RunStats {
	const stops = stopsOf(rows);
	return {
		stops,
		stopsAbnormal: stopsAbnormalOf(stops),
		captureCounts: captureCountsOf(rows),
	};
}
