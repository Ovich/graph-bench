// The shown run's calls from the read API (calls#D23): the list at each live seq, and the call opened, whole.
import type { CallDetail, CallRow } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { readJson } from "../lib/read-json";
import { useReadJson } from "../lib/use-read-json";
import { OPENED_CALL_RETRY_MS } from "./consts";

/** The opened call as the page has it: the one asked for, read, failed, or still being read; never another call's (V4-2). */
export type OpenedCall =
	| { reading: "pending" }
	| { reading: "done"; detail: CallDetail }
	| { reading: "failed"; problem: string };

interface RunCalls {
	rows: CallRow[];
	/** The shown run's rows are read; until then `rows` is empty, never another run's (experience-fixes#D13). */
	rowsRead: boolean;
	/** The opened call; absent when none is opened. */
	opened?: OpenedCall;
}

/** A run's read API path; its calls, cost and cache are read beneath it. */
const runPathOf = (graphId: string, runName: string) =>
	`/api/runs/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}`;

const callsPathOf = (graphId: string, runName: string) =>
	`${runPathOf(graphId, runName)}/calls`;

/** `callNumber` is the opened call's address part, `0002`. */
export function useRunCalls(
	graphId: string | undefined,
	runName: string | undefined,
	callNumber: string | undefined,
	liveSeq: number,
): RunCalls {
	const read = useReadJson<CallRow[]>(
		graphId && runName ? callsPathOf(graphId, runName) : undefined,
		liveSeq,
	);
	const opened = useOpenedCall(graphId, runName, callNumber, liveSeq);
	const rowsRead = read !== undefined && "value" in read;
	return {
		rows: rowsRead ? read.value : [],
		rowsRead,
		...(opened && { opened }),
	};
}

/** One call whole, read again at each live seq; none while none is asked for. */
export function useOpenedCall(
	graphId: string | undefined,
	runName: string | undefined,
	callNumber: string | undefined,
	liveSeq: number,
): OpenedCall | undefined {
	const [opened, setOpened] = useState<
		{ key: string; call: OpenedCall } | undefined
	>(undefined);
	const [retry, setRetry] = useState(0);
	const openedKey =
		graphId && runName && callNumber
			? `${graphId}/${runName}/${callNumber}`
			: undefined;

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
			setOpened((held) => {
				if ("value" in reading)
					return {
						key: openedKey,
						call: { reading: "done", detail: reading.value },
					};
				// read before: it stays, the read tried again
				return held?.key === openedKey && held.call.reading === "done"
					? held
					: {
							key: openedKey,
							call: { reading: "failed", problem: reading.problem },
						};
			});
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

	if (!openedKey) return undefined;
	return opened?.key === openedKey ? opened.call : { reading: "pending" };
}
