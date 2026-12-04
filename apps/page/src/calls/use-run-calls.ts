// The shown run's calls from the read API (calls#D23): the list at each live seq, and the call opened, whole.
import type { CallDetail, CallRow } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { OPENED_CALL_RETRY_MS } from "./consts";

/** The opened call as the page has it: the one asked for, read, failed, or still being read; never another call's (V4-2). */
export type OpenedCall =
	| { reading: "pending" }
	| { reading: "done"; detail: CallDetail }
	| { reading: "failed"; problem: string };

export interface RunCalls {
	rows: CallRow[];
	/** The opened call; absent when none is opened. */
	opened?: OpenedCall;
}

type JsonReading<T> = { value: T } | { problem: string };

async function readJson<T>(path: string): Promise<JsonReading<T>> {
	try {
		const response = await fetch(path);
		if (!response.ok)
			return { problem: `${response.status} ${await response.text()}` };
		return { value: (await response.json()) as T };
	} catch (error) {
		return { problem: String(error) };
	}
}

const callsPathOf = (graphId: string, runName: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}/calls`;

/** `callNumber` is the opened call's address part, `0002`. */
export function useRunCalls(
	graphId: string | undefined,
	runName: string | undefined,
	callNumber: string | undefined,
	liveSeq: number,
): RunCalls {
	const [rows, setRows] = useState<CallRow[]>([]);
	const [opened, setOpened] = useState<
		{ key: string; call: OpenedCall } | undefined
	>(undefined);
	const [retry, setRetry] = useState(0);
	const openedKey =
		graphId && runName && callNumber
			? `${graphId}/${runName}/${callNumber}`
			: undefined;

	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads the list again (see-graph#D25).
	useEffect(() => {
		if (!graphId || !runName) {
			setRows([]);
			return;
		}
		let current = true;
		readJson<CallRow[]>(callsPathOf(graphId, runName)).then((reading) => {
			if (current && "value" in reading) setRows(reading.value);
		});
		return () => {
			current = false;
		};
	}, [graphId, runName, liveSeq]);

	// The opened call, read for its own key: an answer for another key is dropped; a failed read is said and tried again (V4-2).
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq and each retry read the call again.
	useEffect(() => {
		if (!openedKey || !graphId || !runName || !callNumber) return;
		let current = true;
		let retryTimer: ReturnType<typeof setTimeout> | undefined;
		readJson<CallDetail>(
			`${callsPathOf(graphId, runName)}/${encodeURIComponent(callNumber)}`,
		).then((reading) => {
			if (!current) return;
			setOpened(
				"value" in reading
					? { key: openedKey, call: { reading: "done", detail: reading.value } }
					: {
							key: openedKey,
							call: { reading: "failed", problem: reading.problem },
						},
			);
			if ("problem" in reading)
				retryTimer = setTimeout(
					() => setRetry((count) => count + 1),
					OPENED_CALL_RETRY_MS,
				);
		});
		return () => {
			current = false;
			clearTimeout(retryTimer);
		};
	}, [openedKey, liveSeq, retry]);

	if (!openedKey) return { rows };
	return {
		rows,
		opened: opened?.key === openedKey ? opened.call : { reading: "pending" },
	};
}
