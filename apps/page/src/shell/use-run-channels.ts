// The channels the shown run changed, for the run header (one-design v2-F2): read from the State reading, again at each live seq.
import type { RunStateView } from "@graph-bench/contracts";
import { useReadJson } from "../lib/use-read-json";
import { statePathOf } from "../state";

export function useRunChannelsChanged(
	graphId: string,
	runName: string | undefined,
	liveSeq: number,
): string[] | undefined {
	const reading = useReadJson<RunStateView>(
		runName ? statePathOf(graphId, runName) : undefined,
		liveSeq,
	);
	if (!reading || "problem" in reading) return undefined;
	return reading.value.runs
		.find((run) => run.run === runName)
		?.changes.map((change) => change.channel);
}
