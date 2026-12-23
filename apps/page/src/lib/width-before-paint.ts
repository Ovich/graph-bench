// An element's width, as what it draws depends on it (names or numbers, a column or a line under the row): read at
// mount, and again in the same frame its width changes, before that frame is drawn. A width set from a ResizeObserver
// as plain state is drawn a frame late: the frame between shows the old layout at the new width, a row 26 px taller for
// one frame when a panel beside the list closes (nothing-moves, the set-aside test, CI 51278280385).
import { type RefObject, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";

export function useWidthBeforePaint(
	box: RefObject<HTMLElement | null>,
): number | undefined {
	const [width, setWidth] = useState<number>();
	useLayoutEffect(() => {
		const element = box.current;
		if (!element) return;
		setWidth(element.clientWidth);
		// a ResizeObserver is called after layout and before paint: rendered at once, the change is in the frame it is seen in
		const watch = new ResizeObserver(() =>
			flushSync(() => setWidth(element.clientWidth)),
		);
		watch.observe(element);
		return () => watch.disconnect();
	}, [box]);
	return width;
}
