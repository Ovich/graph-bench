// How exact a run's calls are (field-019#D3): its model calls counted by capture kind, and the words saying what each
// non-exact kind lacks. Counted from the calls' own capture, never from the server's present state.
import type { CallRow } from "@graph-bench/contracts";

export interface CaptureCounts {
	exact: number;
	stream: number;
	state: number;
}

export function captureCountsOf(rows: CallRow[]): CaptureCounts {
	const counts: CaptureCounts = { exact: 0, stream: 0, state: 0 };
	for (const row of rows)
		if (row.kind === "model" && row.capture) counts[row.capture] += 1;
	return counts;
}

/** What a call from the stream, and one rebuilt from state, lack: the words of every place that says it (US3, US4). */
export const FROM_STREAM_LACKS = "format, tools, params not recorded";
export const FROM_STATE_LACKS = "no request";

/** `capture: exact 1/3 · 1 from stream: … · 1 rebuilt from state: no request`; nothing for a run with no model call. */
export function captureLine(counts: CaptureCounts): string | undefined {
	const total = counts.exact + counts.stream + counts.state;
	if (total === 0) return undefined;
	return [
		`capture: exact ${counts.exact}/${total}`,
		...(counts.stream
			? [`${counts.stream} from stream: ${FROM_STREAM_LACKS}`]
			: []),
		...(counts.state
			? [`${counts.state} rebuilt from state: ${FROM_STATE_LACKS}`]
			: []),
	].join(" · ");
}
