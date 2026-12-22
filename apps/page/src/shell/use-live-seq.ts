import type { LiveMessage } from "@graph-bench/contracts";
import { useEffect, useState } from "react";

/**
 * How many times the records changed since the page opened, from `GET /api/live` (see-graph#D25): a trigger, never a seq
 * to read. The feed's first message tells the seq as it stands, read already by the page's first reads, so only a seq
 * other than the last one counts (V2-8: each read once on load). The browser reconnects by itself.
 */
export function useLiveSeq(): number {
	const [changes, setChanges] = useState(0);
	useEffect(() => {
		const live = new EventSource("/api/live");
		let last: number | undefined;
		live.onmessage = (message) => {
			const { seq } = JSON.parse(message.data) as LiveMessage;
			if (last !== undefined && seq !== last) setChanges((count) => count + 1);
			last = seq;
		};
		return () => live.close();
	}, []);
	return changes;
}
