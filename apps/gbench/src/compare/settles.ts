// What a question not settled could still hide, with how many more conversations would tell.
import {
	CONFIDENCE,
	type CriterionVerdict,
	leastCasesAt,
} from "@graph-bench/contracts";
import { tAt } from "./intervals";

/** The fewest conversations any result can be read on. */
export const CONVERSATIONS_LEAST = leastCasesAt(CONFIDENCE);

/** Past so many times the conversations there are, more of the same would not settle it soon. */
const WORTH_RECORDING = 3;

/** What a question's conversations could still hide: how many could be down, and how many more would settle it. */
export function doubtOf(
	{ winRate, difference, n, needed }: CriterionVerdict,
	confidence: number,
): { couldHide: number; more?: number } {
	// a win rate as a difference: lost everywhere −1, won everywhere 1
	const scale = (rate: number) => 2 * rate - 1;
	const interval = winRate
		? { value: scale(winRate.value), low: scale(winRate.low) }
		: difference;
	if (!interval || n < 2) return { couldHide: n };
	const { value, low } = interval;
	const couldHide = Math.min(n, Math.max(0, Math.round(-low * n)));
	const spread = ((value - low) * Math.sqrt(n)) / tAt(n - 1, confidence);
	for (let more = 1; n + more <= WORTH_RECORDING * n; more++) {
		const total = n + more;
		const off = (tAt(total - 1, confidence) * spread) / Math.sqrt(total);
		if (total >= needed && off < Math.abs(value)) return { couldHide, more };
	}
	return { couldHide };
}
