// The statistics a comparison's verdicts are read with (node-replay §3 compare): a mean over the cases and its 95 %
// interval, a share's interval, and the sign test a guardrail is held by.
import type { CaseInterval } from "@graph-bench/contracts";

export const mean = (values: readonly number[]): number =>
	values.reduce((sum, value) => sum + value, 0) / values.length;

/** Student's t, two sides at 95 %, for 1 to 30 degrees of freedom; past the table its last value stays (a bit wide). */
const T_95 = [
	12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201,
	2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074,
	2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];

/** The mean of the cases' values and its interval; one case alone says nothing of the others: no bound. */
export function intervalOf(byCase: readonly number[]): CaseInterval {
	const value = mean(byCase);
	if (byCase.length < 2)
		return {
			value,
			low: Number.NEGATIVE_INFINITY,
			high: Number.POSITIVE_INFINITY,
		};
	const freedom = byCase.length - 1;
	const spread = Math.sqrt(
		byCase.reduce((sum, each) => sum + (each - value) ** 2, 0) / freedom,
	);
	const t = T_95[Math.min(freedom, T_95.length) - 1] as number;
	const off = (t * spread) / Math.sqrt(byCase.length);
	return { value, low: value - off, high: value + off };
}

/** A share over the cases, kept in 0–1; all won or all lost is bounded where that many in a row happens 1 time in 40. */
export function shareOf(byCase: readonly number[]): CaseInterval {
	const all = byCase[0];
	if ((all === 1 || all === 0) && byCase.every((each) => each === all)) {
		const far = 0.025 ** (1 / byCase.length);
		return all === 1
			? { value: 1, low: far, high: 1 }
			: { value: 0, low: 0, high: 1 - far };
	}
	const { value, low, high } = intervalOf(byCase);
	return { value, low: Math.max(0, low), high: Math.min(1, high) };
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
