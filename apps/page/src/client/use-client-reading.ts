// The shown run's Client reading from the read API (one-design#D14): read again at each live seq; never another run's.
import type { ClientReading } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { readJson } from "../lib/read-json";

const clientPathOf = (graphId: string, runName: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/client`;

export type ClientRead =
	| { reading: "pending" }
	| { reading: "done"; value: ClientReading }
	| { reading: "failed"; problem: string };

export function useClientReading(
	graphId: string,
	runName: string,
	liveSeq: number,
): ClientRead {
	const key = `${graphId}/${runName}`;
	// no run shown yet: nothing to read
	const [read, setRead] = useState<{ key: string; read: ClientRead }>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads the reading again (see-graph#D25).
	useEffect(() => {
		if (!runName) return;
		let current = true;
		readJson<ClientReading>(clientPathOf(graphId, runName)).then((answer) => {
			if (!current) return;
			setRead({
				key,
				read:
					"value" in answer
						? { reading: "done", value: answer.value }
						: { reading: "failed", problem: answer.problem },
			});
		});
		return () => {
			current = false;
		};
	}, [graphId, runName, liveSeq]);
	return read?.key === key ? read.read : { reading: "pending" };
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
