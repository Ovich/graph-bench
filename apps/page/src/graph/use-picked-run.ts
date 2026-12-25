// The run picked beside the drawing: what it did, its calls, and the interrupt it answered.
import type {
	RangeAnswer,
	RangeAnswerOf,
	RunDetail,
	StoreView,
} from "@graph-bench/contracts";
import { useMemo } from "react";
import { useRunCalls } from "../calls";
import { runPathOf } from "../lib/run-address";
import { useReadJson } from "../lib/use-read-json";
import { runCountedFromRows } from "../runs";

export function usePickedRun(
	picked: { graphId: string; run: string; call?: string } | undefined,
	liveSeq: number,
) {
	const path = picked && runPathOf(picked.graphId, picked.run);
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
	// with no task recorded, its store operations tell of a step too; of an outermost run the range's answer has their times
	const store = useReadJson<StoreView | RangeAnswerOf<"store">>(
		!path || detail?.tasks.length !== 0
			? undefined
			: detail.nestedIn
				? `${path}/store`
				: `/api/range/store?${new URLSearchParams({ from: detail.startedAt, to: new Date(Date.parse(detail.startedAt) + 1).toISOString(), graph: detail.graphId, thread: detail.threadId })}`,
		liveSeq,
	);
	const address = `${picked?.graphId}/${picked?.run}`;
	const storeStarts = useMemo((): ReadonlyMap<string, number> => {
		const held = store && "value" in store ? store.value : undefined;
		const ops: { node: string; at?: string }[] =
			(held && "rows" in held ? held.rows[address]?.[0]?.ops : held?.ops) ?? [];
		return new Map(
			[...Map.groupBy(ops, ({ node }) => node)].map(([node, [first]]) => [
				node,
				first?.at ? Date.parse(first.at) : Number.NaN,
			]),
		);
	}, [store, address]);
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
		earlier && runPathOf(earlier.graphId, earlier.name),
		0,
	);
	return {
		run,
		problem: read && "problem" in read ? read.problem : undefined,
		calls: calls.rows,
		storeStarts,
		resumedFrom:
			answered && "value" in answered ? answered.value.interrupt : undefined,
	};
}
