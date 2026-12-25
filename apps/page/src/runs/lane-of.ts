// The stretch of a clock a list draws its rows on: one of a few fixed spans, so what scrolls by seldom changes it.
import type { ClockWindow } from "../lib/clock";

const SPANS_MS = [
	1000, 5000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000, 1_800_000,
	3_600_000,
];

/** The lane for these rows: the one shown while it still holds them and is not far too long, else the smallest fixed span that does. */
export function laneOf(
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
