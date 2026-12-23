// What a number of conversations can settle, said before anything is spent; and what a question not settled could still
// hide, with how many more would tell.
import {
	CONFIDENCE,
	type CriterionGrader,
	type CriterionVerdict,
	leastCasesAt,
	scoreOf,
	tuningConfidence,
} from "@graph-bench/contracts";
import { plural } from "../lib/plural";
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
	while (heldBackForLook(looks) <= heldBack) looks++;
	return looks;
}

/** The confirmations those held back still allow, after the looks any experiment took at them. */
export const confirmationsLeftOf = (heldBack: number, taken: number): number =>
	Math.max(0, looksIn(heldBack) - taken);

/** The fewest conversations held back that allow one more look past `looksTaken`: each asks for stronger evidence. */
export const heldBackForLook = (looksTaken: number): number =>
	leastCasesAt(1 - 0.05 / 2 ** looksTaken);

/** Whether those held back allow no look past the ones taken. */
export const isHeldBackSpent = (
	heldBack: number,
	looksTaken: number,
): boolean => looksTaken > 0 && looksIn(heldBack) <= looksTaken;

/** `exp:3's finish`, `exp:2's finish, exp:3's finish`: the experiments whose finish looked, each once. */
const takenByText = (takenBy: readonly number[]): string =>
	[...new Set(takenBy)]
		.sort((one, other) => one - other)
		.map((n) => `exp:${n}'s finish`)
		.join(", ");

/**
 * What the looks at those held back leave, and which experiment took them (the pool is the graph's, across experiments):
 * `one confirmation`, `one confirmation, taken by exp:3's finish: none left`, `3 confirmations, 1 taken by exp:3's finish: 2 left`.
 */
function looksText(heldBack: number, takenBy: readonly number[]): string {
	const looks = looksIn(heldBack);
	const all = looks === 1 ? "one confirmation" : `${looks} confirmations`;
	const taken = takenBy.length;
	if (!taken) return all;
	const left = Math.max(0, looks - taken);
	return `${all}, ${looks === 1 ? "taken" : `${Math.min(looks, taken)} taken`} by ${takenByText(takenBy)}: ${left || "none"} left`;
}

/** `12 to work on: only a version that wins on 10 of them can read better · 6 conversations held back: one confirmation`. */
export function settlesText({
	workedOn,
	heldBack,
	looksTakenBy,
	canWin,
}: {
	workedOn: number;
	heldBack: number;
	/** The experiment of each look any experiment took already at those held back, by its finish. */
	looksTakenBy: readonly number[];
	/** Whether a question is asked that a version can win. */
	canWin: boolean;
}): string {
	const wins = canWin
		? fewestWins(workedOn, tuningConfidence(heldBack > 0, 1))
		: undefined;
	return [
		`${workedOn} to work on${wins ? `: only a version that wins on ${wins === workedOn ? `all ${wins}` : `${wins} of them`} can read better` : ""}`,
		...(heldBack
			? [
					`${plural(heldBack, "conversation")} held back: ${looksText(heldBack, looksTakenBy)}`,
				]
			: []),
	].join(" · ");
}

/** From so many conversations on, a third is held back to confirm on, and trying more versions asks for no more of them. */
export const CONVERSATIONS_SPLIT = 2 * leastCasesAt(CONFIDENCE);

/** How many versions so many conversations can read as better with none held back: each one more asks for more evidence. */
function versionsIn(conversations: number): number {
	let versions = 0;
	while (leastCasesAt(tuningConfidence(false, versions + 1)) <= conversations)
		versions++;
	return versions;
}

interface FewAsked {
	/** The conversations worked on. */
	conversations: number;
	/** How many more it takes for a third to be held back; none when some are. */
	more?: number;
	/** How many once `start` has put the conversations on no side yet on the worked-on side (T85), when that is more. */
	moreOnceStarted?: number;
	tried: number;
}

const ORDINALS = new Intl.PluralRules("en", { type: "ordinal" });
const ENDINGS: Partial<Record<Intl.LDMLPluralRule, string>> = {
	one: "st",
	two: "nd",
	few: "rd",
};
/** `a 26th`, `a 3rd`, `an 8th`. */
const ordinalOf = (n: number): string =>
	`${/^(8|11$|18$)/.test(String(n)) ? "an" : "a"} ${n}${ENDINGS[ORDINALS.select(n)] ?? "th"}`;

/** What few conversations allow, and what to do. */
export function fewText({
	conversations,
	more,
	moreOnceStarted,
	tried,
}: FewAsked): string {
	const there = `${conversations} ${conversations === 1 ? "conversation" : "conversations"}`;
	const split = more
		? `From ${CONVERSATIONS_SPLIT}, a third is held back, and you can try as many versions as you like: record ${more} more first${moreOnceStarted && moreOnceStarted > more ? `, ${moreOnceStarted} once started` : ""}`
		: undefined;
	const least = leastCasesAt(CONFIDENCE);
	if (conversations < least)
		return [
			`${there} to work on: on so few no version can read better, nor worse. Good for reading outputs side by side, and for what a check passes or fails`,
			`${least - conversations} more can settle ${more ? "one version" : "a version"}`,
			...(split ? [split] : []),
		].join(". ");
	const versions = versionsIn(conversations);
	const enough = `enough for ${versions === 1 ? "one version" : `${versions} versions`}`;
	const next =
		versions === 1
			? `a second needs ${conversations + 1}`
			: `${ordinalOf(versions + 1)} needs ${conversations + 1} conversations`;
	return `${there}, none held back: ${enough}; ${
		tried
			? `${tried} ${tried === 1 ? "was" : "were"} tried`
			: `${next}, and confirming on the same ones proves less`
	}. ${split}`;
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

/**
 * T14: the smallest change `n` counted cases can read as better or worse at the bar, in the one score unit (−100…+100):
 * where the interval just clears no change with the cases agreeing as well as they can (its variance at the floor,
 * intervals.ts: one whole unit over n). A smaller change reads "can't tell" however the judges answer; none below the
 * fewest a result needs.
 */
export function smallestChangeOf(
	n: number,
	heldBack: number,
	grader: CriterionGrader,
): number | undefined {
	const confidence = tuningConfidence(heldBack > 0, 1);
	if (n < leastCasesAt(confidence)) return undefined;
	const off = tAt(n - 1, confidence) / n;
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
	heldBack: number,
	graders: readonly CriterionGrader[],
): string | undefined {
	const by = Map.groupBy(
		[...new Set(graders)].flatMap((grader) => {
			const change = smallestChangeOf(n, heldBack, grader);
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
