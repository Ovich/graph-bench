// Earlier parts of the range read without being scrolled to: while something is looked for in all of it, or the next of a
// count is in one of them.
import { useEffect, useState } from "react";
import type { RunsPlace } from "./runs-place";

type Parts = Pick<RunsPlace, "earlier" | "readsEarlier" | "readEarlier">;

/** One part after another, to the range's start, while `isWanted`. */
export function useReadsOn(place: Parts, isWanted: boolean): void {
	const { earlier, readsEarlier } = place;
	const isNext = isWanted && earlier !== undefined && !readsEarlier;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once for each part.
	useEffect(() => {
		if (isNext) place.readEarlier?.();
	}, [isNext, earlier?.before]);
}

/**
 * What pressing a count opens: the first of `keys`, then at each press the next, around. With `all` of them not read yet,
 * the parts that hold the others are read before it goes around.
 */
export function useNextOf(
	place: Parts,
	keys: string[],
	all: number,
	opened: string | undefined,
	onOpen: (key: string) => void,
): { toNext: () => void; isReading: boolean } {
	const [seeks, setSeeks] = useState(false);
	const hasAll = place.earlier === undefined || keys.length >= all;
	useReadsOn(place, seeks && !hasAll);
	const [first] = keys;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once they are read.
	useEffect(() => {
		if (!seeks || !hasAll) return;
		setSeeks(false);
		if (first) onOpen(first);
	}, [seeks, hasAll]);
	return {
		isReading: seeks,
		toNext: () => {
			const next = keys[opened === undefined ? 0 : keys.indexOf(opened) + 1];
			if (next) onOpen(next);
			else if (!hasAll) setSeeks(true);
			else if (first) onOpen(first);
		},
	};
}
