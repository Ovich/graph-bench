// What a number of conversations can read, said before anything is spent; and what a question not settled could still
// hide, with how many more would tell.
import {
	CONFIDENCE,
	type CriterionGrader,
	type CriterionVerdict,
	leastCasesAt,
	scoreOf,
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

/**
 * T14: the smallest change `n` counted cases can read as better or worse at the bar, in the one score unit (−100…+100):
 * where the interval just clears no change with the cases agreeing as well as they can (its variance at the floor,
 * intervals.ts: one whole unit over n). A smaller change reads "can't tell" however the judges answer; none below the
 * fewest a result needs.
 */
export function smallestChangeOf(
	n: number,
	grader: CriterionGrader,
): number | undefined {
	if (n < CONVERSATIONS_LEAST) return undefined;
	const off = tAt(n - 1, CONFIDENCE) / n;
	// a pick's per-case value runs −1…1, a win rate half as far
	const change = grader === "pairwise" ? (off + 1) / 2 : off;
	return Math.min(
		100,
		Math.ceil(scoreOf(grader, grader === "pairwise", change)),
	);
}

/** `with 6 conversations, only a change of ±43 or more can read better or worse (±11 on a graded one)`; none on too few. */
export function smallestChangeText(
	n: number,
	graders: readonly CriterionGrader[],
): string | undefined {
	const by = Map.groupBy(
		[...new Set(graders)].flatMap((grader) => {
			const change = smallestChangeOf(n, grader);
			return change === undefined ? [] : [{ grader, change }];
		}),
		({ change }) => change,
	);
	const [first, ...rest] = [...by].sort(([one], [other]) => other - one);
	if (!first) return undefined;
	const others = rest.map(
		([change, held]) =>
			`±${change} on ${held.map(({ grader }) => (grader === "single" ? "a 1–5 grade" : grader)).join(", ")}`,
	);
	return `with ${n} ${n === 1 ? "conversation" : "conversations"}, only a change of ±${first[0]} or more can read better or worse${others.length ? ` (${others.join("; ")})` : ""}`;
}
