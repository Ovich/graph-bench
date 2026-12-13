// A stretch of a run's clock, its ticks and the words for a moment or a span.
export interface ClockWindow {
	fromMs: number;
	toMs: number;
}

const STEPS_MS = [
	1, 5, 10, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000,
	120_000, 300_000, 600_000, 1_800_000, 3_600_000,
];

const stepOf = (spanMs: number, ticks: number): number =>
	STEPS_MS.find((step) => spanMs / step <= ticks) ?? spanMs;

/** The marks of an axis, inside the stretch. */
export function ticksOf(fromMs: number, toMs: number, count = 4): number[] {
	const step = stepOf(toMs - fromMs, count);
	const ticks: number[] = [];
	for (let at = Math.ceil(fromMs / step) * step; at <= toMs; at += step)
		ticks.push(at);
	return ticks;
}

/** `15 ms`, `2.5 s`, `48 s`, `3:20`: a moment on the run's clock, or a time taken. */
export function clockWords(ms: number): string {
	if (ms < 100) return `${Math.round(ms)} ms`;
	if (ms < 10_000) return `${+(ms / 1000).toFixed(1)} s`;
	if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
	const seconds = Math.round(ms / 1000);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** `30 s`, `2 min`: a span in the column's head. */
export const spanWords = (ms: number): string =>
	ms < 60_000
		? clockWords(ms)
		: ms < 120_000 && ms % 60_000
			? `${Math.round(ms / 1000)} s`
			: `${+(ms / 60_000).toFixed(1)} min`;
