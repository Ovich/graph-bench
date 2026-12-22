// The time now, kept fresh: a duration or an age said on the page moves without a read. Every reader ticks on the same
// wall-clock boundaries, so two ages of one moment said in two places read alike (T65 V2-24).
import { useEffect, useState } from "react";

/** How long until the next multiple of `everyMs` on the wall clock. */
const untilBoundary = (everyMs: number) => everyMs - (Date.now() % everyMs);

export function useNow(everyMs: number): number {
	const [now, setNow] = useState(Date.now());
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		const tick = () => {
			setNow(Date.now());
			timer = setTimeout(tick, untilBoundary(everyMs));
		};
		timer = setTimeout(tick, untilBoundary(everyMs));
		return () => clearTimeout(timer);
	}, [everyMs]);
	return now;
}
