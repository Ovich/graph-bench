// What a question not settled could still hide.
import type { CriterionVerdict } from "@graph-bench/contracts";

/** How many of a question's cases could be down, as far as its interval goes. */
export function couldHideOf({
	winRate,
	difference,
	n,
}: CriterionVerdict): number {
	// a win rate as a difference: lost everywhere −1, won everywhere 1
	const low = winRate ? 2 * winRate.low - 1 : difference?.low;
	return low === undefined || n < 2
		? n
		: Math.min(n, Math.max(0, Math.round(-low * n)));
}
