// The statistics a comparison's verdicts are read with (node-replay §3 compare): a mean over the cases and its 95 %
// interval, a share's interval, the fewest cases a verdict is read on, and the sign test a guardrail is held by.
import type { CaseInterval } from "@graph-bench/contracts";

export const mean = (values: readonly number[]): number =>
	values.reduce((sum, value) => sum + value, 0) / values.length;

/** Student's t, two sides at 95 %, for 1 to 30 degrees of freedom; past the table its last value stays (a bit wide). */
const T_95 = [
	12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201,
	2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074,
	2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];

/** Below this many cases a criterion reads "too few cases", whatever its interval (node-replay#D16). */
export const LEAST_CASES = 5;

/**
 * The mean of the cases' values and its t interval at 95 %, never zero-width (node-replay#D16): the cases' variance is
 * floored at what it would be had one case of n differed by one `unit` (a grade point, a whole pass), unit² / n. A
 * t interval over a bootstrap: the same cases give the same bounds every time, and at small n a bootstrap of identical
 * values is zero-width however it is corrected. One case alone says nothing of the others: no bound.
 */
export function intervalOf(byCase: readonly number[], unit = 1): CaseInterval {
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
		byCase.reduce((sum, each) => sum + (each - value) ** 2, 0) / freedom,
		unit ** 2 / n,
	);
	const t = T_95[Math.min(freedom, T_95.length) - 1] as number;
	const off = (t * Math.sqrt(variance)) / Math.sqrt(n);
	return { value, low: value - off, high: value + off };
}

/** z for two sides at 95 %. */
const Z_95 = 1.959964;

/** A share over the cases (each case's share 0–1) and its Wilson score interval at 95 %: inside 0–1, never zero-width. */
export function wilsonOf(byCase: readonly number[]): CaseInterval {
	const value = mean(byCase);
	const n = byCase.length;
	const zz = Z_95 ** 2;
	const centre = (value + zz / (2 * n)) / (1 + zz / n);
	const off =
		(Z_95 / (1 + zz / n)) *
		Math.sqrt((value * (1 - value)) / n + zz / (4 * n ** 2));
	return {
		value,
		low: Math.max(0, centre - off),
		high: Math.min(1, centre + off),
	};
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
