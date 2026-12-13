// The shown run's state view, for the header: the channels it changed, its thread's runs, and whether a value ended as
// another type than declared (one-design v2-F2); read again at each live seq.
import type { RunStateView } from "@graph-bench/contracts";
import { useReadJson } from "../lib/use-read-json";
import { statePathOf } from "../state";

export function useRunState(
	graphId: string,
	runName: string | undefined,
	liveSeq: number,
): RunStateView | undefined {
	const reading = useReadJson<RunStateView>(
		runName ? statePathOf(graphId, runName) : undefined,
		liveSeq,
	);
	return reading && "value" in reading ? reading.value : undefined;
}
