// The range shown, read for the view shown, and kept a while: another view and back finds it as it was, then reads what
// moved. A range whose bounds go with the clock is asked again when they do.
import type { RangeView } from "@graph-bench/contracts";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
	type AskedRange,
	openRange,
	type RangeReader,
	type RangeReading,
	rangePathOf,
} from "./range-reader";
import {
	boundsOf,
	movesIn,
	type RangeBounds,
	type TimeRange,
} from "./time-range";

/** The longest a timer waits: a computer that slept is asked again soon after. */
const LONGEST_WAIT_MS = 60_000;

export function useRangeBounds(range: TimeRange): RangeBounds {
	const [, setMoved] = useState(0);
	const key = JSON.stringify(range);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the range.
	useEffect(() => {
		let timer: ReturnType<typeof setTimeout>;
		const wait = () => {
			const ms = movesIn(range, new Date());
			if (ms === undefined) return;
			timer = setTimeout(
				() => {
					setMoved((count) => count + 1);
					wait();
				},
				Math.min(ms, LONGEST_WAIT_MS),
			);
		};
		wait();
		return () => clearTimeout(timer);
	}, [key]);
	return boundsOf(range, new Date());
}

/** Ranges read lately, the last one last. */
const KEPT_MOST = 10;
const kept = new Map<string, RangeReader<RangeView>>();

function readerOf<View extends RangeView>(
	view: View,
	asked: AskedRange,
): RangeReader<View> {
	const key = rangePathOf(view, asked);
	const reader = kept.get(key) ?? openRange<RangeView>(view, asked);
	kept.delete(key);
	kept.set(key, reader);
	if (kept.size > KEPT_MOST) kept.delete(kept.keys().next().value as string);
	return reader as unknown as RangeReader<View>;
}

const NOTHING_READ: RangeReading<RangeView> = {};
const nothing = () => undefined;

/** `asked` undefined reads nothing. */
export function useRange<View extends RangeView>(
	view: View,
	asked: AskedRange | undefined,
	liveSeq: number,
	/** When the bench last answered anything. */
	heardAt?: number,
): RangeReading<View> & { readEarlier: () => void } {
	const key = asked && rangePathOf(view, asked);
	const reader = asked && readerOf(view, asked);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the reader.
	const subscribe = useCallback(
		(onChange: () => void) => reader?.subscribe(onChange) ?? nothing,
		[key],
	);
	const reading = useSyncExternalStore(
		subscribe,
		() => reader?.reading() ?? (NOTHING_READ as unknown as RangeReading<View>),
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads what moved.
	useEffect(() => reader?.tick(), [key, liveSeq]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each answer of the bench's is the trigger.
	useEffect(() => reader?.heard(), [heardAt]);
	return { ...reading, readEarlier: reader?.earlier ?? nothing };
}
