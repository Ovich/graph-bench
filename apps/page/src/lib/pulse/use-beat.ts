import { useEffect, useRef, useState } from "react";

/** What happens within this time of a ring is that ring. */
const RING_MS = 1_000;

/** A count that grows when `seen` changes, at most once a second; what was there as the page opened is no event. */
export function useBeat(seen: number): number {
	const [beat, setBeat] = useState(0);
	const last = useRef({ seen, at: Number.NEGATIVE_INFINITY });
	useEffect(() => {
		const { seen: before, at } = last.current;
		if (seen === before) return;
		last.current.seen = seen;
		const now = performance.now();
		if (before === 0 || now - at < RING_MS) return;
		last.current.at = now;
		setBeat((count) => count + 1);
	}, [seen]);
	return beat;
}
