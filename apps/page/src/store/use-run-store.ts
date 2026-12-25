// One run's store whole, from its own route: a range's rows hold their values cut.
import type { StoreView } from "@graph-bench/contracts";
import { useMemo } from "react";
import { readJson } from "../lib/read-json";
import { runPathOf } from "../lib/run-address";
import { useReadJson } from "../lib/use-read-json";
import type { RunPlace } from "./store-lines";
import { type StoreRow, storeRowsOf } from "./store-rows";

const storePathOf = ({ graphId, name }: RunPlace) =>
	`${runPathOf(graphId, name)}/store`;

const rowIn = (view: StoreView, open: string) =>
	storeRowsOf(view).find((row) => row.open === open);

/** An item as a run left it, whole; `row` none while it is read, or when the run no more has it. */
export function useWholeRow(
	run: RunPlace | undefined,
	open: string,
	liveSeq: number,
): { row?: StoreRow; problem?: string } {
	const read = useReadJson<StoreView>(run && storePathOf(run), liveSeq);
	return useMemo(() => {
		if (!read) return {};
		if ("problem" in read) return { problem: read.problem };
		const row = rowIn(read.value, open);
		return row ? { row } : { problem: "the run holds it no more" };
	}, [read, open]);
}

/** An item's value at a run's end, whole. */
export async function wholeValueOf(
	run: RunPlace,
	open: string,
): Promise<unknown> {
	const read = await readJson<StoreView>(storePathOf(run));
	return "value" in read ? rowIn(read.value, open)?.after : undefined;
}
