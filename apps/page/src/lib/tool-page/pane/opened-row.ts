// The list while something opened from it is shown beside it or under it: whether the run needs its strip is decided from
// the list as it is closed, so opening never moves it; the opened row is brought into view once the layout has settled,
// a row of context around it; closing puts the list back where it was and the focus on the row.
import {
	type RefObject,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

const ROW = 26;
const FRAMES_MAX = 20;

/** Whether the rows overflow the list with nothing opened. */
export function useOverflowsClosed(
	scroller: RefObject<HTMLElement | null>,
	rowCount: number,
	otherHeight: number,
): boolean {
	const [overflows, setOverflows] = useState(
		rowCount * ROW > (globalThis.innerHeight ?? Number.POSITIVE_INFINITY),
	);
	useLayoutEffect(() => {
		const box = scroller.current?.closest<HTMLElement>(".splitbox");
		if (!box) return;
		const measure = () =>
			setOverflows(rowCount * ROW + otherHeight > box.clientHeight);
		measure();
		const resized = new ResizeObserver(measure);
		resized.observe(box);
		return () => resized.disconnect();
	}, [scroller, rowCount, otherHeight]);
	return overflows;
}

export function useOpenedRow(
	scroller: RefObject<HTMLElement | null>,
	opened: string | undefined,
) {
	const before = useRef<{ opened?: string; scrollTop: number }>({
		scrollTop: 0,
	});
	const was = useRef<string>(undefined);
	// read while rendering the change, before the list is resized under it
	if (opened && !was.current && scroller.current)
		before.current = { opened, scrollTop: scroller.current.scrollTop };
	useEffect(() => {
		const root = scroller.current;
		const closed = was.current;
		was.current = opened;
		if (!root) return;
		const rowOf = (key: string) =>
			root.querySelector<HTMLElement>(`[data-open-key="${CSS.escape(key)}"]`);
		// the list is resized, and a fold that held the row opens, in the frames after: until then there is nothing to bring
		let frame = 0;
		let left = FRAMES_MAX;
		const settle = () => {
			left -= 1;
			const row = rowOf(opened ?? closed ?? "");
			if (left > FRAMES_MAX - 2 || (!row && left > 0)) {
				frame = requestAnimationFrame(settle);
				return;
			}
			if (opened) {
				keepInView(root, row);
				// taken far from where it was, by a link to the row: closing it there would lose the row
				const isFar =
					Math.abs(root.scrollTop - before.current.scrollTop) >
					root.clientHeight;
				if (isFar) before.current = { opened, scrollTop: root.scrollTop };
				return;
			}
			if (!closed) return;
			root.scrollTop = before.current.scrollTop;
			if (before.current.opened !== closed) keepInView(root, row);
			row?.focus({ preventScroll: true });
		};
		frame = requestAnimationFrame(settle);
		return () => cancelAnimationFrame(frame);
	}, [opened, scroller]);
}

function keepInView(root: HTMLElement, row: HTMLElement | null) {
	if (!row) return;
	const box = root.getBoundingClientRect();
	const at = row.getBoundingClientRect();
	const head = root.querySelector<HTMLElement>(".dt-head")?.offsetHeight ?? 0;
	const top = at.top - box.top - head - ROW;
	const bottom = at.bottom - box.top + ROW - root.clientHeight;
	if (top < 0) root.scrollTop += top;
	else if (bottom > 0) root.scrollTop += bottom;
}
