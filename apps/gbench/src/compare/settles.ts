// What a number of conversations can settle, said before anything is spent; and what a question not settled could still
// hide, with how many more would tell.
import {
	type CriterionVerdict,
	leastCasesAt,
	tuningConfidence,
} from "@graph-bench/contracts";
import { tAt, winRateOf } from "./intervals";

/** The fewest of `n` conversations a version must win, losing the rest, to read better. */
function fewestWins(n: number, confidence: number): number | undefined {
	if (n < leastCasesAt(confidence)) return undefined;
	for (let wins = Math.ceil(n / 2); wins <= n; wins++) {
		const deltas = Array.from({ length: n }, (_, at) => (at < wins ? 1 : -1));
		if (winRateOf(deltas, confidence).low > 0.5) return wins;
	}
	return undefined;
}

/** How many looks so many held-back conversations allow: each asks for stronger evidence, so for more of them. */
function looksIn(heldBack: number): number {
	let looks = 0;
	while (leastCasesAt(1 - 0.05 / 2 ** looks) <= heldBack) looks++;
	return looks;
}

/** `6 to work on: only a version that wins on all 6 can read better · 6 held back: one confirmation`. */
export function settlesText(workedOn: number, heldBack: number): string {
	const wins = fewestWins(workedOn, tuningConfidence(heldBack > 0, 1));
	const looks = looksIn(heldBack);
	return [
		`${workedOn} to work on: only a version that wins on ${wins === workedOn ? `all ${wins}` : `${wins} of them`} can read better`,
		heldBack
			? `${heldBack} held back: ${looks === 1 ? "one confirmation" : `${looks} confirmations`}`
			: "none held back: a result is confirmed on the same conversations, which proves less",
	].join(" · ");
}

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
