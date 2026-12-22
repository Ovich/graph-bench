import type { LiveMessage } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { waitAfterMissed } from "./bench-connection";

/**
 * How many times the records changed since the page opened, from `GET /api/live` (see-graph#D25): a trigger, never a seq
 * to read. The feed's first message tells the seq as it stands, read already by the page's first reads, so only a seq
 * other than the last one counts (V2-8: each read once on load). A feed the bench drops is opened again, later each time
 * it is refused, as the state's poll waits (T127, V2-25): never the browser's own retry every few seconds.
 */
export function useLiveSeq(): number {
	const [changes, setChanges] = useState(0);
	useEffect(() => {
		let live: EventSource | undefined;
		let refused = 0;
		let reopen: ReturnType<typeof setTimeout> | undefined;
		let last: number | undefined;
		const open = () => {
			live = new EventSource("/api/live");
			live.onopen = () => {
				refused = 0;
			};
			live.onmessage = (message) => {
				const { seq } = JSON.parse(message.data) as LiveMessage;
				if (last !== undefined && seq !== last)
					setChanges((count) => count + 1);
				last = seq;
			};
			live.onerror = () => {
				live?.close();
				reopen = setTimeout(open, waitAfterMissed(refused));
				refused++;
			};
		};
		open();
		return () => {
			clearTimeout(reopen);
			live?.close();
		};
	}, []);
	return changes;
}
