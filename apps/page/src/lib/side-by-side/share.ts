// The side's width, as a part of the frame: any, as long as both sides keep the least they can be read in; past the list's
// least the side takes all of it. One width for the whole app, kept.
import { useEffect, useState } from "react";

/** The least either side is read in, in pixels. */
const LIST_LEAST = 380;
const SIDE_LEAST = 400;
/** All of the width, in percent. */
export const WHOLE = 100;
/** What one press of an arrow moves the line by. */
const KEY_STEP = 2;

/** What `asked` percent comes to in a frame this wide. */
export function shareIn(asked: number, frame: number): number {
	const most = WHOLE - (LIST_LEAST / frame) * 100;
	if (asked > most) return WHOLE;
	return Math.max(asked, Math.min(most, (SIDE_LEAST / frame) * 100));
}

/** ← gives the side more, → less; from the whole width → brings the list back at its least. */
export function shareByKey(
	share: number,
	key: string,
	frame: number,
): number | undefined {
	const by =
		key === "ArrowLeft"
			? KEY_STEP
			: key === "ArrowRight"
				? -KEY_STEP
				: undefined;
	if (by === undefined) return undefined;
	if (share === WHOLE)
		return by > 0 ? WHOLE : WHOLE - (LIST_LEAST / frame) * 100;
	return shareIn(share + by, frame);
}

const KEPT = "graph-bench.side";
function remembered(): number | undefined {
	try {
		const held = Number(localStorage.getItem(KEPT));
		return held > 0 && held < WHOLE ? held : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The width, and how to choose another; `undefined` goes back to `start`. The whole width is for what is open now: closed,
 * the list is back, and the next thing opens beside it, at the width remembered.
 */
export function useShare(
	start: number,
	open: boolean,
): { share: number; choose: (share: number | undefined) => void } {
	const [beside, setBeside] = useState(() => remembered() ?? start);
	const [whole, setWhole] = useState(false);
	useEffect(() => {
		if (!open) setWhole(false);
	}, [open]);
	return {
		share: whole ? WHOLE : beside,
		choose: (share) => {
			setWhole(share === WHOLE);
			if (share === WHOLE) return;
			setBeside(share ?? start);
			try {
				if (share === undefined) localStorage.removeItem(KEPT);
				else localStorage.setItem(KEPT, String(share));
			} catch {
				// a browser that keeps nothing: the width holds until the page goes
			}
		},
	};
}
