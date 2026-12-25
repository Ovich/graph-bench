// What the shown run's header says of its state: the channels it changed, its thread's runs, and whether a value ended as
// another type than declared (one-design v2-F2); read again at each live seq.
import type { RunStateHead } from "@graph-bench/contracts";
import { useReadJson } from "../lib/use-read-json";
import { statePathOf } from "../state";

export function useRunState(
	graphId: string,
	runName: string | undefined,
	liveSeq: number,
): RunStateHead | undefined {
	const reading = useReadJson<RunStateHead>(
		runName ? `${statePathOf(graphId, runName)}/head` : undefined,
		liveSeq,
	);
	return reading && "value" in reading ? reading.value : undefined;
}
