// The statistics a comparison's verdicts are read with (node-replay §3 compare): a mean over the cases and its 95 %
// interval (or a stricter one), a win rate's interval, and the sign test a guardrail is held by.
import { type CaseInterval, CONFIDENCE } from "@graph-bench/contracts";

export const mean = (values: readonly number[]): number =>
	values.reduce((sum, value) => sum + value, 0) / values.length;

/** Where `within` (the share of a law between −x and x) reaches `confidence`, below `most`. */
function halfWidthAt(
	within: (x: number) => number,
	confidence: number,
	most: number,
): number {
	let [low, high] = [0, most];
	for (let step = 0; step < 80; step++) {
		const middle = (low + high) / 2;
		if (within(middle) < confidence) low = middle;
		else high = middle;
	}
	return low;
}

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

/** The normal law between −x and x, by its series. */
function withinNormal(x: number): number {
	let term = x;
	let sum = x;
	for (let k = 1; k < 150; k++) {
		term *= -(x ** 2) / (2 * k);
		sum += term / (2 * k + 1);
	}
	return sum * Math.sqrt(2 / Math.PI);
}

/** Past this many degrees of freedom the interval stays as wide: a bit wide, never too firm. */
const FREEDOM_MOST = 30;

/** Student's t at a confidence. */
export function tAt(freedom: number, confidence: number): number {
	const within = (x: number) => withinT(x, Math.min(freedom, FREEDOM_MOST));
	return Number(halfWidthAt(within, confidence, 1e6).toFixed(3));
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
	const variance = Math.max(
		byCase.reduce((sum, each) => sum + (each - value) ** 2, 0) / freedom +
			(wider * unit ** 2) / n,
		unit ** 2 / n,
	);
	const off = (tAt(freedom, confidence) * Math.sqrt(variance)) / Math.sqrt(n);
	return { value, low: value - off, high: value + off };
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
	const { value, low, high } = intervalOf(
		deltas,
		1,
		confidence,
		WIN_RATE_WIDER,
	);
	return { value: rate(value), low: rate(low), high: rate(high) };
}

/** How comparisons drawn before `winRateOf` read a win rate, kept so that they read as they were shown: Wilson's score interval, one yes or no a case. */
export function wilsonOf(
	byCase: readonly number[],
	confidence = CONFIDENCE,
): CaseInterval {
	const value = mean(byCase);
	const n = byCase.length;
	const z = Number(halfWidthAt(withinNormal, confidence, 6).toFixed(6));
	const zz = z ** 2;
	const centre = (value + zz / (2 * n)) / (1 + zz / n);
	const off =
		(z / (1 + zz / n)) *
		Math.sqrt((value * (1 - value)) / n + zz / (4 * n ** 2));
	return {
		value,
		low: Math.max(0, centre - off),
		high: Math.min(1, centre + off),
	};
}

/** The fewest of `n` that must go down to be clearly more than `up`; none when not even the rest of them would. */
export function breaksFrom(n: number, up: number): number | undefined {
	for (let down = up + 1; down + up <= n; down++)
		if (isClearlyMore(down, up)) return down;
	return undefined;
}

/** Two-sided sign test: whether `down` against `up` is clearly more than chance, at 5 %. */
export function isClearlyMore(down: number, up: number): boolean {
	const n = down + up;
	if (down <= up || n === 0) return false;
	let tail = 0;
	let ways = 1;
	for (let k = 0; k <= up; k++) {
		tail += ways;
		ways = (ways * (n - k)) / (k + 1);
	}
	return (2 * tail) / 2 ** n < 0.05;
}
