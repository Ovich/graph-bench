// G-7: the app's own runs (app-project#1261, T83) write no Activity row: the foot says them among the agent's acts, in
// time, so its newest line is the turn's newest run. Rows made here are events, never acts: the page follows none.
import type { ActivityRow, RunListing } from "@graph-bench/contracts";
import { isAppStartedRun } from "../runs/app-run";

export function withAppRunRows(
	rows: ActivityRow[],
	runs: RunListing[],
): ActivityRow[] {
	const said = new Set(rows.map((row) => `${row.graphId}/${row.run}`));
	const runRows = runs
		.filter(
			(run) => isAppStartedRun(run) && !said.has(`${run.graphId}/${run.name}`),
		)
		.map(
			(run, at): ActivityRow => ({
				// below every real seq: a key of its own, never read as newer than a row of the records
				seq: -(at + 1),
				at: run.startedAt,
				kind: "event",
				act: false,
				graphId: run.graphId,
				run: run.name,
				text: `${run.graphId}/${run.name} ran${run.startedBy === "seeded" ? ", seeded" : " in the app"}`,
			}),
		);
	return [...rows, ...runRows].sort((one, other) =>
		one.at < other.at ? -1 : one.at > other.at ? 1 : 0,
	);
}
