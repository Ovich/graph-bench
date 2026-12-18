// The comparison detail's split between the comparison and the pair (prototype `split-line`): the pair's share of the
// width, 30 to 65 %, dragged, moved with ← →, reset by a double click, kept in the browser for the next visit.
import { useCallback, useState } from "react";

export const PAIR_WIDTH_KEY = "gbench.atlas.pairWidth";
/** The share the pair begins with, and gets back on a double click. */
export const PAIR_WIDTH_BEGIN = 46;
const PAIR_WIDTH_MIN = 30;
const PAIR_WIDTH_MAX = 65;
/** One arrow key's step. */
const PAIR_WIDTH_STEP = 2;

export const pairWidthWithin = (width: number): number =>
	Math.max(PAIR_WIDTH_MIN, Math.min(PAIR_WIDTH_MAX, width));

/** The pair's width after a key: ← widens it (the line moves left), → narrows it; another key changes nothing. */
export function pairWidthAfterKey(
	width: number,
	key: string,
): number | undefined {
	if (key === "ArrowLeft") return pairWidthWithin(width + PAIR_WIDTH_STEP);
	if (key === "ArrowRight") return pairWidthWithin(width - PAIR_WIDTH_STEP);
	return undefined;
}

/** The pair's width with the line dragged to `x`: the share right of it, of the split's box. */
export const pairWidthAtPointer = (
	box: { left: number; right: number },
	x: number,
): number =>
	pairWidthWithin(((box.right - x) / (box.right - box.left || 1)) * 100);

/** The width kept, or the one it begins with. */
export function keptPairWidth(storage: Pick<Storage, "getItem">): number {
	const kept = Number(storage.getItem(PAIR_WIDTH_KEY));
	return Number.isFinite(kept) && kept > 0
		? pairWidthWithin(kept)
		: PAIR_WIDTH_BEGIN;
}

const storageOf = (): Storage | undefined => {
	try {
		return globalThis.localStorage;
	} catch {
		return undefined;
	}
};

/** The width, and the line's handlers for the pointer, the keys and the double click. */
export function usePairSplit() {
	const [width, setWidth] = useState(() => {
		const storage = storageOf();
		return storage ? keptPairWidth(storage) : PAIR_WIDTH_BEGIN;
	});
	const keep = useCallback((next: number) => {
		const within = pairWidthWithin(next);
		setWidth(within);
		storageOf()?.setItem(PAIR_WIDTH_KEY, String(within));
	}, []);
	const line = {
		onPointerDown: (event: React.PointerEvent<HTMLElement>) =>
			event.currentTarget.setPointerCapture(event.pointerId),
		onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
			const line = event.currentTarget;
			if (!line.hasPointerCapture(event.pointerId)) return;
			const box = line.parentElement?.getBoundingClientRect();
			if (box) keep(pairWidthAtPointer(box, event.clientX));
		},
		onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
			const next = pairWidthAfterKey(width, event.key);
			if (next === undefined) return;
			event.preventDefault();
			keep(next);
		},
		onDoubleClick: () => keep(PAIR_WIDTH_BEGIN),
	};
	return { width, line };
}
