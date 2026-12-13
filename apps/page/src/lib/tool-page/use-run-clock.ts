// A run's clock against its rows. Rows are in the order they were sent, so a screenful is a stretch of time. A run whose
// rows all fit draws its lane whole and has no strip; a longer one draws the lane at one of a few fixed spans, moved
// only when scrolling stops, and the strip above frames the rows in view as they go by.
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { ClockWindow } from "../clock";

export interface RunClockView {
	/** What the lane draws. */
	lane: ClockWindow;
	/** What the rows in view cover, for the strip's frame. */
	inView: ClockWindow;
}

const SPANS_MS = [
	1000, 5000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 1_800_000,
	3_600_000,
];
const SETTLED_MS = 140;

/**
 * `scroller` holds rows carrying `data-from` and `data-to`, ms from the run's start, and is measured again when its rows change. `windowed`: the run is long enough
 * for a strip; otherwise the lane is the whole run, whatever is scrolled.
 */
export function useRunClock(
	scroller: RefObject<HTMLElement | null>,
	spanMs: number,
	windowed: boolean,
): RunClockView {
	const all = { fromMs: 0, toMs: spanMs };
	const [view, setView] = useState<RunClockView>({ lane: all, inView: all });
	const frame = useRef(0);
	const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `all` is made of `spanMs`.
	useLayoutEffect(() => {
		const root = scroller.current;
		if (!root || !windowed) {
			setView({ lane: all, inView: all });
			return;
		}
		const look = (settled: boolean) => {
			const inView = coveredBy(root, spanMs);
			setView((was) => ({
				inView,
				lane: settled ? laneOf(inView, was.lane, spanMs) : was.lane,
			}));
		};
		const onScroll = () => {
			cancelAnimationFrame(frame.current);
			frame.current = requestAnimationFrame(() => look(false));
			clearTimeout(settle.current);
			settle.current = setTimeout(() => look(true), SETTLED_MS);
		};
		look(true);
		root.addEventListener("scroll", onScroll, { passive: true });
		const resized = new ResizeObserver(onScroll);
		resized.observe(root);
		// other rows (a filter, a new call) are measured again
		const changed = new MutationObserver(onScroll);
		changed.observe(root, { childList: true, subtree: true });
		return () => {
			cancelAnimationFrame(frame.current);
			clearTimeout(settle.current);
			root.removeEventListener("scroll", onScroll);
			resized.disconnect();
			changed.disconnect();
		};
	}, [scroller, spanMs, windowed]);
	return view;
}

function coveredBy(root: HTMLElement, spanMs: number): ClockWindow {
	const box = root.getBoundingClientRect();
	const top =
		box.top + (root.querySelector<HTMLElement>(".dt-head")?.offsetHeight ?? 0);
	let fromMs = Number.POSITIVE_INFINITY;
	let toMs = 0;
	for (const row of root.querySelectorAll<HTMLElement>("[data-from]")) {
		const at = row.getBoundingClientRect();
		if (at.bottom <= top || at.top >= box.bottom) continue;
		fromMs = Math.min(fromMs, Number(row.dataset.from));
		toMs = Math.max(toMs, Number(row.dataset.to));
	}
	return toMs === 0 ? { fromMs: 0, toMs: spanMs } : { fromMs, toMs };
}

/** The lane for these rows: the one shown while it still holds them and is not far too long, else the smallest fixed span that does. */
function laneOf(
	inView: ClockWindow,
	was: ClockWindow,
	spanMs: number,
): ClockWindow {
	const needed = inView.toMs - inView.fromMs;
	const shown = was.toMs - was.fromMs;
	if (
		SPANS_MS.includes(shown) &&
		inView.fromMs >= was.fromMs &&
		inView.toMs <= was.toMs &&
		needed > shown / 5
	)
		return was;
	for (const span of SPANS_MS) {
		if (span >= spanMs) break;
		const grid = span / 4;
		const fromMs = Math.floor(inView.fromMs / grid) * grid;
		if (fromMs + span >= inView.toMs) return { fromMs, toMs: fromMs + span };
	}
	return { fromMs: 0, toMs: spanMs };
}
