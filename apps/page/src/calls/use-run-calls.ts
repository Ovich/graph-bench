// The shown run's calls from the read API (calls#D23): the list at each live seq, and the call opened, whole.
import type { CallDetail, CallRow } from "@graph-bench/contracts";
import { useEffect, useState } from "react";

export interface RunCalls {
	rows: CallRow[];
	/** The call opened, once read. */
	opened?: CallDetail;
}

async function readJson<T>(path: string): Promise<T | undefined> {
	try {
		const response = await fetch(path);
		return response.ok ? ((await response.json()) as T) : undefined;
	} catch {
		return undefined;
	}
}

/** `callNumber` is the opened call's address part, `0002`. */
export function useRunCalls(
	graphId: string | undefined,
	runName: string | undefined,
	callNumber: string | undefined,
	liveSeq: number,
): RunCalls {
	const [calls, setCalls] = useState<RunCalls>({ rows: [] });
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads the calls again (see-graph#D25).
	useEffect(() => {
		if (!graphId || !runName) {
			setCalls({ rows: [] });
			return;
		}
		let current = true;
		const base = `/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/calls`;
		(async () => {
			const rows = (await readJson<CallRow[]>(base)) ?? [];
			const opened = callNumber
				? await readJson<CallDetail>(
						`${base}/${encodeURIComponent(callNumber)}`,
					)
				: undefined;
			if (current) setCalls({ rows, opened });
		})();
		return () => {
			current = false;
		};
	}, [graphId, runName, callNumber, liveSeq]);
	return calls;
}

/** A model call's address part: `1` is `0001` (calls#D11). */
export const callNumberOf = (n: number): string => String(n).padStart(4, "0");
