// The statistics a comparison's verdicts are read with (node-replay §3 compare): a mean over the cases and its 95 %
// interval (or a stricter one), and a win rate's interval.
import { type CaseInterval, CONFIDENCE } from "@graph-bench/contracts";

export const mean = (values: readonly number[]): number =>
	values.reduce((sum, value) => sum + value, 0) / values.length;

/** Student's t between −x and x, exact for whole degrees of freedom (Abramowitz & Stegun 26.7.3–4). */
function withinT(x: number, freedom: number): number {
	const angle = Math.atan(x / Math.sqrt(freedom));
	const isOdd = freedom % 2 === 1;
	let term = isOdd ? Math.cos(angle) : 1;
	let sum = freedom === 1 ? 0 : term;
	for (let k = isOdd ? 3 : 2; k < freedom; k += 2) {
		term *= ((k - 1) / k) * Math.cos(angle) ** 2;
		sum += term;
	}
	return isOdd
		? (2 / Math.PI) * (angle + Math.sin(angle) * sum)
		: Math.sin(angle) * sum;
}

/** Past this many degrees of freedom the interval stays as wide: a bit wide, never too firm. */
const FREEDOM_MOST = 30;

/** Student's t at a confidence: where the share of its law between −x and x reaches it. */
export function tAt(freedom: number, confidence: number): number {
	let [low, high] = [0, 1e6];
	for (let step = 0; step < 80; step++) {
		const middle = (low + high) / 2;
		if (withinT(middle, Math.min(freedom, FREEDOM_MOST)) < confidence)
			low = middle;
		else high = middle;
	}
	return Number(low.toFixed(3));
}

/**
 * The mean of the cases' values and its t interval at `confidence`, never zero-width (node-replay#D16): the cases' variance is
 * floored at what it would be had one case of n differed by one `unit` (a grade point, a whole pass), unit² / n. A
 * t interval over a bootstrap: the same cases give the same bounds every time, and at small n a bootstrap of identical
 * values is zero-width however it is corrected. One case alone says nothing of the others: no bound.
 */
export function intervalOf(
	byCase: readonly number[],
	unit = 1,
	confidence = CONFIDENCE,
	wider = 0,
): CaseInterval {
	const value = mean(byCase);
	const n = byCase.length;
	if (n < 2)
		return {
			value,
			low: Number.NEGATIVE_INFINITY,
			high: Number.POSITIVE_INFINITY,
		};
	const freedom = n - 1;
	const seen =
		byCase.reduce((sum, each) => sum + (each - value) ** 2, 0) / freedom +
		(wider * unit ** 2) / n;
	const least = unit ** 2 / n;
	const off =
		(tAt(freedom, confidence) * Math.sqrt(Math.max(seen, least))) /
		Math.sqrt(n);
	return {
		value,
		low: value - off,
		high: value + off,
		...(seen < least ? { isNarrowest: true } : {}),
	};
}

/**
 * How much of a whole case's change, over n, a win rate's variance is widened by. A case's picks are bounded and few, and
 * the plain t interval then reads "better" by chance a little too often on few cases. The size is fitted on made-up judges,
 * no law: about the 2.5 % promised where cases differ evenly, past it, about 6 % at worst, where most cases gain a little and some
 * lose outright, 3.5 % where each is won or lost outright, 3.2 % on one sample a case (the audit's settings, from 6 cases up:
 * intervals.test.ts).
 */
const WIN_RATE_WIDER = 0.2;

/** The win rate over the cases, from each case's `delta` (−1 to 1, all its picks together): the t interval of their real spread, inside 0–1. */
export function winRateOf(
	deltas: readonly number[],
	confidence = CONFIDENCE,
): CaseInterval {
	const rate = (delta: number) => Math.min(1, Math.max(0, (delta + 1) / 2));
	const read = intervalOf(deltas, 1, confidence, WIN_RATE_WIDER);
	return {
		...read,
		value: rate(read.value),
		low: rate(read.low),
		high: rate(read.high),
	};
}

/**
 * C3-5: how far a version compared with itself moves by chance alone, in `intervalOf`'s units: 0 ± the t half-width of its
 * cases' values taken about no change, never about their own mean. Which of its two draws is shown second is arbitrary, so
 * the band is the same either way round and always holds 0; a drift from one draw to the next counts as noise. Over n − 1,
 * as `intervalOf`'s variance about the mean: never narrower than that interval's half-width on the same values (the stats
 * review's sign-off). Floored and widened as `intervalOf`; one case alone gives no bound. `narrower`: how many times
 * narrower than on these values, for means of more replays than theirs.
 */
export function noChangeBandOf(
	byCase: readonly number[],
	{ confidence = CONFIDENCE, wider = 0, narrower = 1 } = {},
): { low: number; high: number } {
	const n = byCase.length;
	if (n < 2)
		return { low: Number.NEGATIVE_INFINITY, high: Number.POSITIVE_INFINITY };
	const variance = Math.max(
		byCase.reduce((sum, each) => sum + each ** 2, 0) / (n - 1) + wider / n,
		1 / n,
	);
	const off =
		(tAt(n - 1, confidence) * Math.sqrt(variance)) / Math.sqrt(n) / narrower;
	return { low: -off, high: off };
}

/** C3-5: a pairwise question's no-change band as a win rate, inside 0–1, widened as `winRateOf`. */
export function winRateBandOf(
	deltas: readonly number[],
	confidence = CONFIDENCE,
	narrower = 1,
): { low: number; high: number } {
	const rate = (delta: number) => Math.min(1, Math.max(0, (delta + 1) / 2));
	const { low, high } = noChangeBandOf(deltas, {
		confidence,
		wider: WIN_RATE_WIDER,
		narrower,
	});
	return { low: rate(low), high: rate(high) };
}
