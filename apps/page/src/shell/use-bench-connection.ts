import { useCallback, useEffect, useRef, useState } from "react";
import {
	type BenchConnection,
	connectionAfter,
	initialConnection,
	POLL_INTERVAL_MS,
	POLL_SILENT_AFTER_MS,
	pollInstanceState,
} from "./bench-connection";

/** Polls `GET /api/state` every 2 s and at each live seq; the page is plain, so a restarted instance simply answers again. */
export function useBenchConnection(
	liveSeq: number,
): BenchConnection & { pollNow: () => void } {
	const [connection, setConnection] = useState(initialConnection);
	const poll = useRef<() => void>(() => undefined);
	// One poll at a time, on one timer: overlapping polls abort and answer out of order, which flipped the status. One
	// in flight is waited for, its silence said meanwhile: aborted, a bench slower than the limit never filled the page.
	useEffect(() => {
		let stopped = false;
		let inFlightSince: number | undefined;
		const pollOnce = async () => {
			if (inFlightSince !== undefined) {
				if (Date.now() - inFlightSince >= POLL_SILENT_AFTER_MS)
					setConnection((previous) =>
						connectionAfter(previous, { kind: "timedOut" }),
					);
				return;
			}
			inFlightSince = Date.now();
			const outcome = await pollInstanceState();
			inFlightSince = undefined;
			if (stopped) return;
			setConnection((previous) => connectionAfter(previous, outcome));
		};
		poll.current = pollOnce;
		pollOnce();
		const timer = setInterval(pollOnce, POLL_INTERVAL_MS);
		return () => {
			stopped = true;
			clearInterval(timer);
		};
	}, []);
	// a new live seq reads at once (see-graph#D25), never beside a poll still in flight
	// biome-ignore lint/correctness/useExhaustiveDependencies: the seq is the trigger.
	useEffect(() => {
		poll.current();
	}, [liveSeq]);
	const pollNow = useCallback(() => poll.current(), []);
	return { ...connection, pollNow };
}
