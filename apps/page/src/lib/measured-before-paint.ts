// What a component lays itself out by, read from the page (a width, a height, whether it overflows): read at mount, and
// again in the same frame it changes, before that frame is drawn. A measure set from a ResizeObserver as plain state is
// drawn a frame late: the frame between shows the old layout at the new size (a row 26 px taller for one frame when a
// panel beside the versions list closed: nothing-moves, the set-aside test, CI 51278280385).
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

/**
 * `readOf` the element `targetOf` finds, at mount and each time it, or one of `watchedOf` it, changes size. `targetOf`
 * and `readOf` are read as they are at that moment; the element is found once, at mount.
 */
export function useMeasuredBeforePaint<Measure>(
	targetOf: () => HTMLElement | null | undefined,
	readOf: (element: HTMLElement) => Measure,
	watchedOf: (element: HTMLElement) => (Element | null)[] = (element) => [
		element,
	],
): Measure | undefined {
	const [measure, setMeasure] = useState<Measure>();
	const latest = useRef({ targetOf, readOf, watchedOf });
	latest.current = { targetOf, readOf, watchedOf };
	useLayoutEffect(() => {
		const element = latest.current.targetOf();
		if (!element) return;
		const read = () => latest.current.readOf(element);
		setMeasure(read);
		// a ResizeObserver is called after layout and before paint: rendered at once, the change is in the frame it is seen in
		const watch = new ResizeObserver(() => flushSync(() => setMeasure(read)));
		for (const each of latest.current.watchedOf(element))
			if (each) watch.observe(each);
		return () => watch.disconnect();
	}, []);
	return measure;
}

/** An element's width (its client width), read before the frame that changes it is drawn. */
export const useWidthBeforePaint = (
	box: RefObject<HTMLElement | null>,
): number | undefined =>
	useMeasuredBeforePaint(
		() => box.current,
		(element) => element.clientWidth,
	);
