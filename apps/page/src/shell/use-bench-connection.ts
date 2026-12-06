import { useEffect, useRef, useState } from "react";
import {
	type BenchConnection,
	connectionAfter,
	initialConnection,
	POLL_INTERVAL_MS,
	pollInstanceState,
} from "./bench-connection";

/** Polls `GET /api/state` every 2 s and at each live seq; a 401 (a restarted instance) reloads, and the instance serves the link-used page. */
export function useBenchConnection(liveSeq: number): BenchConnection {
	const [connection, setConnection] = useState(initialConnection);
	const poll = useRef<() => void>(() => undefined);
	// One poll at a time, on one timer: overlapping polls abort and answer out of order, which flipped the status.
	useEffect(() => {
		let stopped = false;
		let inFlight = false;
		const pollOnce = async () => {
			if (inFlight) return;
			inFlight = true;
			const outcome = await pollInstanceState();
			inFlight = false;
			if (stopped) return;
			if (outcome.kind === "session-ended") {
				location.reload();
				return;
			}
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
	return connection;
}
