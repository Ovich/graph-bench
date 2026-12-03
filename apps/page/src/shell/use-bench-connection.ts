import { useEffect, useState } from "react";
import {
	type BenchConnection,
	connectionAfter,
	initialConnection,
	POLL_INTERVAL_MS,
	pollInstanceState,
} from "./bench-connection";

/** Polls `GET /api/state` every 2 s; a 401 (a restarted instance) reloads, and the instance serves the link-used page. */
export function useBenchConnection(): BenchConnection {
	const [connection, setConnection] = useState(initialConnection);
	useEffect(() => {
		let stopped = false;
		const pollOnce = async () => {
			const outcome = await pollInstanceState();
			if (stopped) return;
			if (outcome.kind === "session-ended") {
				location.reload();
				return;
			}
			setConnection((previous) => connectionAfter(previous, outcome));
		};
		pollOnce();
		const timer = setInterval(pollOnce, POLL_INTERVAL_MS);
		return () => {
			stopped = true;
			clearInterval(timer);
		};
	}, []);
	return connection;
}
