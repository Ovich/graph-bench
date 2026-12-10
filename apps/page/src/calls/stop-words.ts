// How the page says a run's stop reasons (field-019#D2, D13, D14): the counts come served as `RunSummary.stops`, and which
// reasons end abnormally comes served beside them; the page keeps no list of either.
import type { RunSummary } from "@graph-bench/contracts";

type StopsOfRun = Pick<RunSummary, "stops" | "stopsAbnormal">;

/** `research 2 end_turn, 1 tool_use · strategy 1 end_turn, ⚠ 1 refusal`: the CLI's `stop:` line, without its label. */
export function stopCountsWordsOf(run: StopsOfRun): string | undefined {
	const stops = run.stops ?? {};
	const abnormal = new Set(run.stopsAbnormal ?? []);
	const nodes = Object.entries(stops);
	if (nodes.length === 0) return undefined;
	return nodes
		.map(([node, reasons]) => {
			const counted = Object.entries(reasons).map(([reason, count]) =>
				abnormal.has(reason) ? `⚠ ${count} ${reason}` : `${count} ${reason}`,
			);
			return `${node} ${counted.join(", ")}`;
		})
		.join(" · ");
}

/** The run header's `stop ⚠ 1 refusal`: abnormal ends summed, the first reason named; undefined when every end was normal. */
export function stopFlagWordsOf(run: StopsOfRun): string | undefined {
	const abnormal = new Set(run.stopsAbnormal ?? []);
	const counts = new Map<string, number>();
	for (const reasons of Object.values(run.stops ?? {}))
		for (const [reason, count] of Object.entries(reasons))
			if (abnormal.has(reason))
				counts.set(reason, (counts.get(reason) ?? 0) + count);
	const [first] = [...counts.keys()];
	if (first === undefined) return undefined;
	const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
	const others = counts.size - 1;
	return `⚠ ${total} ${first}${others > 0 ? ` +${others} more` : ""}`;
}

/** A row's stop cell: the reason, flagged `⚠` when the answer says it ended abnormally; `—` with no reply. */
export function stopCellWordsOf(row: {
	stopReason?: string | null;
	stopAbnormal?: boolean;
}): string {
	if (!row.stopReason) return "—";
	return row.stopAbnormal ? `⚠ ${row.stopReason}` : row.stopReason;
}
