import { useEffect, useState } from "react";
import { followLiveFeed } from "./live-feed";

/**
 * How many times the records changed since the page opened, from `GET /api/live` (see-graph#D25): a trigger, never a seq
 * to read. The feed's first message tells the seq as it stands, read already by the page's first reads, so only a seq
 * other than the last one counts (V2-8: each read once on load). A tab nobody sees counts nothing, so it reads nothing;
 * what changed meanwhile counts once when it is shown again.
 */
export function useLiveSeq(): number {
	const [changes, setChanges] = useState(0);
	useEffect(() => {
		let last: number | undefined;
		let isDue = false;
		const count = () => {
			if (document.hidden || !isDue) return;
			isDue = false;
			setChanges((held) => held + 1);
		};
		const stop = followLiveFeed((seq) => {
			if (last !== undefined && seq !== last) isDue = true;
			last = seq;
			count();
		});
		document.addEventListener("visibilitychange", count);
		return () => {
			document.removeEventListener("visibilitychange", count);
			stop();
		};
	}, []);
	return changes;
}
