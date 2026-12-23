// A run's store, read from the instance at each live seq (store-capture §5): the Store tool's rows. Its tab shows for
// every run (L-8); a run with none says why in the tool's own empty state.
import type { StoreView } from "@graph-bench/contracts";
import type { JsonReading } from "../lib/read-json";
import { useReadJson } from "../lib/use-read-json";

const storePathOf = (graphId: string, runName: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/store`;

export interface RunStore {
	reading: JsonReading<StoreView> | undefined;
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
	return { reading };
}
