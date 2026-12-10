// A model call's stop reason, shown and counted (field-019#D1, #D2, #D13). The two lists live here only: the CLI
// reads them and serves their verdict as `stopAbnormal`, so the page keeps none.
import type { CallRow } from "@graph-bench/contracts";

/** Ends a caller sees as routine: `tool_use` ends every agent tool turn, `stop_sequence` is a stop it asked for. */
const NORMAL_STOP_REASONS = ["end_turn", "tool_use", "stop_sequence"];

// Everything else is abnormal: `refusal`, `max_tokens`, `model_context_window_exceeded`, `pause_turn`, and any word
// the API adds later.

/** What a call with no reply counts as. */
const NO_STOP_REASON = "—";

export const isAbnormalStop = (reason: string | null | undefined): boolean =>
	typeof reason === "string" &&
	reason !== NO_STOP_REASON &&
	!NORMAL_STOP_REASONS.includes(reason);

/** A stop reason as one word of a row: `⚠ refusal` when abnormal, the reason as is otherwise, `—` for none. */
export const stopWordOf = (reason: string | null | undefined): string =>
	reason ? (isAbnormalStop(reason) ? `⚠ ${reason}` : reason) : NO_STOP_REASON;

/** Model calls by send time, then call number: a node's place in `stop:` is its first call's, never its row's (field-019#D2). */
function inCallOrder(rows: CallRow[]): CallRow[] {
	return rows
		.filter((row) => row.kind === "model")
		.sort(
			(left, right) =>
				(left.sentAt ?? "").localeCompare(right.sentAt ?? "") ||
				(left.n ?? 0) - (right.n ?? 0),
		);
}

/** The model calls' stop reasons counted per node (in order of its first call), reasons in order of first appearance. */
export function stopsOf(
	rows: CallRow[],
): Record<string, Record<string, number>> {
	const stops: Record<string, Record<string, number>> = {};
	for (const row of inCallOrder(rows)) {
		const reason = row.stopReason || NO_STOP_REASON;
		const node = stops[row.node] ?? {};
		node[reason] = (node[reason] ?? 0) + 1;
		stops[row.node] = node;
	}
	return stops;
}

/** The abnormal reasons among `stops`, in order of first appearance. */
export function stopsAbnormalOf(
	stops: Record<string, Record<string, number>>,
): string[] {
	const reasons = Object.values(stops).flatMap((node) => Object.keys(node));
	return [...new Set(reasons)].filter(isAbnormalStop);
}

/** `stop: research 2 end_turn, 1 tool_use · strategy 1 end_turn, ⚠ 1 refusal`; nothing for a run with no model call. */
export function stopsLine(
	stops: Record<string, Record<string, number>>,
): string | undefined {
	const nodes = Object.entries(stops).map(
		([node, reasons]) =>
			`${node} ${Object.entries(reasons)
				.map(
					([reason, count]) =>
						`${isAbnormalStop(reason) ? "⚠ " : ""}${count} ${reason}`,
				)
				.join(", ")}`,
	);
	return nodes.length ? `stop: ${nodes.join(" · ")}` : undefined;
}
