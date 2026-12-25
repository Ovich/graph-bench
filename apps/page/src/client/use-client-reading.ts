// The shown run's Client reading from the read API (one-design#D14): read again at each live seq; never another run's.
import type { ClientReading } from "@graph-bench/contracts";
import { useMemo } from "react";
import { runPathOf } from "../lib/run-address";
import { useReadJson } from "../lib/use-read-json";

export const clientPathOf = (graphId: string, runName: string) =>
	`${runPathOf(graphId, runName)}/client`;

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
