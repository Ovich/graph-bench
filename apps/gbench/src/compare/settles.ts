// What a number of conversations can settle, said before anything is spent; and what a question not settled could still
// hide, with how many more would tell.
import {
	CONFIDENCE,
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

/** `12 to work on: only a version that wins on 10 of them can read better · 6 held back: one confirmation`. */
export function settlesText(
	workedOn: number,
	heldBack: number,
	canWin = true,
): string {
	const wins = canWin
		? fewestWins(workedOn, tuningConfidence(heldBack > 0, 1))
		: undefined;
	const looks = looksIn(heldBack);
	return [
		`${workedOn} to work on${wins ? `: only a version that wins on ${wins === workedOn ? `all ${wins}` : `${wins} of them`} can read better` : ""}`,
		...(heldBack
			? [
					`${heldBack} held back: ${looks === 1 ? "one confirmation" : `${looks} confirmations`}`,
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
export function fewText({ conversations, more, tried }: FewAsked): string {
	const there = `${conversations} ${conversations === 1 ? "conversation" : "conversations"}`;
	const split = more
		? `From ${CONVERSATIONS_SPLIT}, a third is held back, and you can try as many versions as you like: record ${more} more first`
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
