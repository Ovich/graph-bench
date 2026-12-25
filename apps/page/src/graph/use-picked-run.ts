// The run picked beside the drawing: what it did, its calls, and the interrupt it answered.
import type { RangeAnswer, RunDetail, StoreView } from "@graph-bench/contracts";
import { useMemo } from "react";
import { useRunCalls } from "../calls";
import { useReadJson } from "../lib/use-read-json";
import { runCountedFromRows } from "../runs";

const NO_NODE: string[] = [];

export function usePickedRun(
	picked: { graphId: string; run: string; call?: string } | undefined,
	liveSeq: number,
) {
	const pathOf = (graphId: string, name: string) =>
		`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(name)}`;
	const path = picked && pathOf(picked.graphId, picked.run);
	const read = useReadJson<RunDetail>(path, liveSeq);
	const calls = useRunCalls(
		picked?.graphId,
		picked?.run,
		picked?.call,
		liveSeq,
	);
	const detail = read && "value" in read ? read.value : undefined;
	const run = useMemo(
		() => runCountedFromRows(detail, calls.rows, calls.rowsRead),
		[detail, calls.rows, calls.rowsRead],
	);
	// with no task recorded, its store operations tell of a step too
	const store = useReadJson<StoreView>(
		path && detail?.tasks.length === 0 ? `${path}/store` : undefined,
		liveSeq,
	);
	// the run before it on its thread: the interrupt a resume answered is the playback's first position
	const before = useReadJson<RangeAnswer<never>>(
		detail?.threadId && detail.tasks.length > 0
			? `/api/range/runs?${new URLSearchParams({ from: new Date(0).toISOString(), to: detail.startedAt, graph: detail.graphId, thread: detail.threadId })}`
			: undefined,
		0,
	);
	const earlier =
		before && "value" in before ? before.value.runs.at(-1) : undefined;
	const answered = useReadJson<RunDetail>(
		earlier && pathOf(earlier.graphId, earlier.name),
		0,
	);
	return {
		run,
		problem: read && "problem" in read ? read.problem : undefined,
		calls: calls.rows,
		storeNodes: useMemo(
			() =>
				store && "value" in store
					? [...new Set(store.value.ops.map(({ node }) => node))]
					: NO_NODE,
			[store],
		),
		resumedFrom:
			answered && "value" in answered ? answered.value.interrupt : undefined,
	};
}
