// The shown run's Client reading from the read API (one-design#D14): read again at each live seq; never another run's.
import type { ClientReading } from "@graph-bench/contracts";
import { useMemo } from "react";
import { useReadJson } from "../lib/use-read-json";

const clientPathOf = (graphId: string, runName: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/client`;

type ClientRead =
	| { reading: "pending" }
	| { reading: "done"; value: ClientReading }
	| { reading: "failed"; problem: string };

export function useClientReading(
	graphId: string,
	runName: string,
	liveSeq: number,
): ClientRead {
	// no run shown yet: nothing to read
	const reading = useReadJson<ClientReading>(
		runName ? clientPathOf(graphId, runName) : undefined,
		liveSeq,
	);
	return useMemo(() => {
		if (!reading) return { reading: "pending" };
		return "value" in reading
			? { reading: "done", value: reading.value }
			: { reading: "failed", problem: reading.problem };
	}, [reading]);
}

/** The OUT rows of the run that are a `change` with no state write, and the channels they looked for: the Client tab's ⚠ (prototype `tool-tabs`). */
export function useClientMismatches(
	graphId: string,
	runName: string,
	liveSeq: number,
): { count: number; looked: string[] } {
	const read = useClientReading(graphId, runName, liveSeq);
	const rows =
		read.reading === "done"
			? read.value.out.filter((row) => row.mismatch !== undefined)
			: [];
	return {
		count: rows.length,
		looked: [
			...new Set(rows.flatMap((row) => (row.looked ? [row.looked] : []))),
		],
	};
}
