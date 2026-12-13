// The scrolling list inside a ToolPage: its width, whether its rows overflow it, the run's clock against the rows in
// view, and the opened row kept in view.
import type { RefObject } from "react";
import { type ClockWindow, useWidth } from "../clock";
import { useOpenedRow, useOverflowsClosed } from "./pane";
import { useRunClock } from "./use-run-clock";

/** The key and the head above the rows, and the space under them. */
const LIST_REST = 70;

/** The first row still running at this moment, at the list's top. */
function scrollToMoment(scroller: HTMLElement | null, ms: number) {
	const rows = [
		...(scroller?.querySelectorAll<HTMLElement>("[data-from]") ?? []),
	];
	const row = rows.find((each) => Number(each.dataset.to) >= ms) ?? rows.at(-1);
	if (!scroller || !row) return;
	const head = scroller.querySelector<HTMLElement>(".dt-head");
	scroller.scrollTop +=
		row.getBoundingClientRect().top -
		scroller.getBoundingClientRect().top -
		(head?.offsetHeight ?? 0);
}

/** The scrolling list inside a ToolPage. With `spanMs`, its rows carry `data-from` and `data-to`. */
export function useToolList(list: {
	rowCount: number;
	opened?: string;
	otherHeight?: number;
	spanMs?: number;
}): {
	ref: RefObject<HTMLDivElement | null>;
	width: number;
	/** The rows do not fit with nothing opened: the run strip is drawn. */
	long: boolean;
	lane: ClockWindow;
	inView: ClockWindow;
	toMoment: (ms: number) => void;
} {
	const { ref, width } = useWidth<HTMLDivElement>();
	const long = useOverflowsClosed(
		ref,
		list.rowCount,
		list.otherHeight ?? LIST_REST,
	);
	const { lane, inView } = useRunClock(
		ref,
		list.spanMs ?? 1,
		long && list.spanMs !== undefined,
	);
	useOpenedRow(ref, list.opened);
	return {
		ref,
		width,
		long,
		lane,
		inView,
		toMoment: (ms) => scrollToMoment(ref.current, ms),
	};
}
