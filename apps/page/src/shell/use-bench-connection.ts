import { useCallback, useEffect, useRef, useState } from "react";
import {
	type BenchConnection,
	connectionAfter,
	initialConnection,
	POLL_INTERVAL_MS,
	POLL_SILENT_AFTER_MS,
	pollInstanceState,
	waitAfterMissed,
} from "./bench-connection";

/** Polls `GET /api/state` every 2 s and at each live seq, less often while it refuses (V2-25); the page is plain, so a
 * restarted instance simply answers again. */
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
		let missed = 0;
		let askedAt = 0;
		const pollOnce = async () => {
			if (inFlightSince !== undefined) {
				if (Date.now() - inFlightSince >= POLL_SILENT_AFTER_MS)
					setConnection((previous) =>
						connectionAfter(previous, { kind: "timedOut" }),
					);
				return;
			}
			inFlightSince = askedAt = Date.now();
			const outcome = await pollInstanceState();
			inFlightSince = undefined;
			if (stopped) return;
			missed = outcome.kind === "unreachable" ? missed + 1 : 0;
			setConnection((previous) => connectionAfter(previous, outcome));
		};
		poll.current = pollOnce;
		pollOnce();
		// every 2 s, a refusing bench asked only once its wait is over; a slow one in flight looked at still
		const timer = setInterval(() => {
			// a tab nobody sees asks nothing; shown again, it asks at once
			if (document.hidden) return;
			if (
				inFlightSince !== undefined ||
				// half a tick's slack: a timer a millisecond early never skips a tick
				Date.now() - askedAt >= waitAfterMissed(missed) - POLL_INTERVAL_MS / 2
			)
				pollOnce();
		}, POLL_INTERVAL_MS);
		const shownAgain = () => {
			if (!document.hidden) pollOnce();
		};
		document.addEventListener("visibilitychange", shownAgain);
		return () => {
			stopped = true;
			document.removeEventListener("visibilitychange", shownAgain);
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
