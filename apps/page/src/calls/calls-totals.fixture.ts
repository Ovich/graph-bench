// The totals of made-up calls, for the tests that draw them.
import {
	type CallRow,
	isModelCall,
	type RangeCallsTotals,
	type RangeRun,
	type RangeTotals,
	stepPathOf,
} from "@graph-bench/contracts";

/** What the bench says of these calls together. */
export function callsTotals(
	runs: RangeRun[],
	rows: Record<string, CallRow[]>,
): Omit<RangeCallsTotals, keyof RangeTotals> {
	const all = runs.flatMap((run) =>
		(rows[run.address] ?? []).map((row) => ({ run, row })),
	);
	const model = all.filter(({ row }) => isModelCall(row));
	const cut = model.filter(({ row }) => row.stopAbnormal);
	const [longest] = model.toSorted(
		(one, other) => (other.row.tookMs ?? 0) - (one.row.tookMs ?? 0),
	);
	return {
		steps: [
			...Map.groupBy(model, ({ run, row }) =>
				[run.graphId, ...stepPathOf(row)].join("/"),
			).values(),
		].map((of) => ({
			graphId: of[0]?.run.graphId ?? "",
			path: of[0] ? stepPathOf(of[0].row) : [],
			calls: of.length,
		})),
		tools: all.filter(({ row }) => row.kind === "tool").length,
		failedCalls: all.filter(({ row }) => row.state === "failed").length,
		cut: {
			calls: cut.length,
			reasons: [...new Set(cut.map(({ row }) => row.stopReason ?? ""))],
		},
		live: all.filter(({ row }) => ["answering", "running"].includes(row.state))
			.length,
		longest: longest?.row.tookMs
			? {
					address: `${longest.run.address}/${longest.row.number}`,
					node: longest.row.node,
					tookMs: longest.row.tookMs,
				}
			: null,
		models: [...new Set(model.flatMap(({ row }) => row.model ?? []))],
		customEvents: all
			.filter(({ row }) => row.kind === "custom")
			.reduce((sum, { row }) => sum + (row.events ?? 1), 0),
	};
}
