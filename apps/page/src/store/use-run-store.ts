// A run's store, read from the instance at each live seq (store-capture §5): the Store tool's rows, and whether the run
// has a store to show at all. One read for the tab and the tool.
import type { StoreView } from "@graph-bench/contracts";
import { useRef } from "react";
import type { JsonReading } from "../lib/read-json";
import { useReadJson } from "../lib/use-read-json";

const storePathOf = (graphId: string, runName: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/store`;

/** Whether a run made any store call. */
const hasStoreCalls = (reading: JsonReading<StoreView> | undefined) =>
	reading !== undefined && "value" in reading && reading.value.ops.length > 0;

export interface RunStore {
	reading: JsonReading<StoreView> | undefined;
	/** The run made store calls; while another run's store is read, what the run before it had, so its tab stays. */
	isShown: boolean;
	/** Why the run has no Store tab, once its store is read (L-c). */
	absence?: string;
}

/** L-c: why a run read has no Store tab: it made no store call, or no hook could capture them; undefined otherwise. */
export function storeAbsenceOf(
	reading: JsonReading<StoreView> | undefined,
): string | undefined {
	if (!reading || !("value" in reading) || hasStoreCalls(reading))
		return undefined;
	return reading.value.uncaptured
		? `none kept: ${reading.value.uncaptured}`
		: "no store call in this run: Store shows for a run with store calls";
}

export function useRunStore(
	graphId: string,
	runName: string | undefined,
	liveSeq: number,
): RunStore {
	const reading = useReadJson<StoreView>(
		runName ? storePathOf(graphId, runName) : undefined,
		liveSeq,
	);
	const shown = useRef({ graphId, isShown: false });
	if (shown.current.graphId !== graphId)
		shown.current = { graphId, isShown: false };
	if (reading) shown.current.isShown = hasStoreCalls(reading);
	const absence = runName ? storeAbsenceOf(reading) : undefined;
	return {
		reading,
		isShown: runName ? shown.current.isShown : false,
		...(absence ? { absence } : {}),
	};
}
