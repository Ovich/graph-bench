// A result in words and figures: its one word, its mark, its figure, its interval; and the days and times beside them.
import {
	type CriterionGrader,
	type CriterionStanding,
	type CriterionVerdict,
	type OverviewVerdict,
	type RoundStop,
	roundStandingWordOf,
	type StandingWord,
	scoreOf,
	standingWordOf,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { identifierOf } from "./criterion-name";

export type ResultTone = "ok" | "err" | "plain";

interface Result {
	word: string;
	mark: string;
	tone: ResultTone;
}

const RESULTS: Record<StandingWord, Result> = {
	better: { word: "better", mark: "▲", tone: "ok" },
	worse: { word: "worse", mark: "▼", tone: "err" },
	same: { word: "same", mark: "=", tone: "plain" },
	"no loss seen": { word: "no loss seen", mark: "=", tone: "plain" },
	"can't tell": { word: "can't tell", mark: "~", tone: "plain" },
};

/** A result in one word and a mark, in colour once it is settled, the CLI's word (contracts' standingWordOf); one not judged
 * yet says so; one on too few cases can't tell, as show says it (V5-4), its reason in contracts' tooFewWordsOf. */
export function resultOf(
	verdict: Pick<OverviewVerdict, "standing" | "guardrail" | "withinSpread">,
): Result {
	const { standing } = verdict;
	if (standing === "not judged yet")
		return { word: "judging", mark: "·", tone: "plain" };
	return RESULTS[standingWordOf(verdict)];
}

/** A round's outcome word as the verdict chip shows it (sequential-testing §4.0): a verdict with its mark and tone; `·
 * judging` while it runs; `~ better out of reach`, `~ stopped: <guard> breached` in the plain tone, never worse's; the quick
 * look's words alone, no mark. */
export function outcomeResultOf(word: string): {
	word: string;
	mark?: string;
	tone: ResultTone;
} {
	if (word in RESULTS) return RESULTS[word as StandingWord];
	if (word === "judging" || word === "not a verdict")
		return { word, mark: "·", tone: "plain" };
	if (word.startsWith("quick look")) return { word, tone: "plain" };
	return { word, mark: "~", tone: "plain" };
}

/** A question read on a round's waves so far, under the bar's `least` (sequential-testing §2.6): too few to tell. */
export const isTooFewOf = (
	verdict: Pick<CriterionVerdict, "standing" | "partial" | "n" | "needed">,
): boolean =>
	verdict.standing === "too few cases" ||
	(verdict.partial === true && verdict.n < verdict.needed);

/** A question's result in one word on its row, the round's word while it runs in waves (sequential-testing §2.6): never
 * better or worse before its last wave; under `least` can't tell; running, `· not a verdict`, uncoloured; stopped, can't
 * tell. A comparison of whole versions reads as `resultOf`. */
export function questionResultOf(
	verdict: CriterionVerdict,
	stop?: RoundStop,
): Result {
	if (!verdict.partial || verdict.standing === "not judged yet")
		return resultOf(verdict);
	if (isTooFewOf(verdict)) return RESULTS["can't tell"];
	const {
		word,
		mark = "·",
		tone,
	} = outcomeResultOf(roundStandingWordOf(verdict, stop));
	return { word, mark, tone };
}

/** The standings that are no result yet (SH3-10, V5-4). */
const NO_RESULT: ReadonlySet<CriterionStanding> = new Set([
	"not judged yet",
	"too few cases",
]);

/** A question with no result yet, in the CLI's words: show's `can't tell` and, as show compare says it, why: `can't tell ·
 * not judged yet` (SH3-10), `can't tell · too few cases` (V5-4); none for a result, or a guard already worse. */
export function noResultWordsOf(
	verdict: Pick<OverviewVerdict, "standing" | "guardrail" | "withinSpread">,
): string | undefined {
	const word = standingWordOf(verdict);
	return NO_RESULT.has(verdict.standing) && word === "can't tell"
		? `${word} · ${verdict.standing}`
		: undefined;
}

/** `12 cases`, `9 cases from 2 conversations` where some share one. */
export const casesWordsOf = (cases: number, conversations: number): string =>
	`${countOf(cases, "case")}${conversations === cases ? "" : ` from ${countOf(conversations, "conversation")}`}`;

/** A real minus sign, never a hyphen (GP1 GUI-7). */
const withMinus = (text: string) => text.replace(/^-/, "−");

/** A value of the verdict's interval in the one score unit (contracts' `scoreOf`). */
const scoreIn = (
	{ winRate, grader }: Pick<OverviewVerdict, "winRate" | "grader">,
	value: number,
): number => scoreOf(grader, Boolean(winRate), value);

/** `+48`, `−10`; a small change never written as none: `+0.4`. */
const signed = (score: number): string => {
	const shown = Math.round(score) || Number(score.toPrecision(1));
	return shown > 0 ? `+${shown}` : withMinus(String(shown));
};

/** `+48`, `−10`, `0`; "" before it is judged. */
export function figureOf(verdict: Scored): string {
	const interval = verdict.winRate ?? verdict.difference;
	return interval ? signed(scoreIn(verdict, interval.value)) : "";
}

/** What a range is scored by: the interval's kind and the question's grader. */
type Scored = Pick<OverviewVerdict, "winRate" | "difference" | "grader">;

/** A range on the question's own scale in the one score unit, held at ±100: `−22 to +24`. */
export function rangeWordsOf(
	verdict: Scored,
	{ low, high }: { low: number; high: number },
): string {
	const bound = (value: number) =>
		Number.isFinite(value) ? signed(scoreIn(verdict, value)) : "?";
	return `${bound(low)} to ${bound(high)}`;
}

/** `−10 to +100`; "" before it is judged. */
export function intervalWordsOf(verdict: Scored): string {
	const interval = verdict.winRate ?? verdict.difference;
	return interval ? rangeWordsOf(verdict, interval) : "";
}

/** What a score comes from, in one sentence: `v2 preferred in 74 % of comparisons.`, `Passed: 75 % in original, 90 % in v2.` */
export function scoreToldOf(
	{
		winRate,
		grader,
		sides,
	}: Pick<CriterionVerdict, "winRate" | "grader" | "sides">,
	a: string,
	b: string,
): string {
	const share = (value: number) => `${Math.round(value * 100)} %`;
	if (winRate)
		return `${b} preferred in ${share(winRate.value)} of comparisons.`;
	if (!sides) return "";
	const SIDES: Record<CriterionGrader, string> = {
		pairwise: "",
		programmatic: `Passed: ${share(sides.a)} in ${a}, ${share(sides.b)} in ${b}.`,
		"yes or no": `Yes: ${share(sides.a)} in ${a}, ${share(sides.b)} in ${b}.`,
		single: `Graded ${sides.a.toFixed(1)} of 5 in ${a}, ${sides.b.toFixed(1)} in ${b}.`,
	};
	return SIDES[grader];
}

/** The standing as it is told in words. */
export function standingTold(
	verdict: Pick<OverviewVerdict, "standing" | "guardrail">,
): string {
	const word = standingWordOf(verdict);
	return word === "no loss seen" || word === "worse" ? word : verdict.standing;
}

/** A question read otherwise against the version it was built on: `Against v3, the version it was built on: worse.`; none
 * when both read alike. */
export const besideWordsOf = (
	here: string,
	there: string,
	parent: string,
): string | undefined =>
	here === there || here === "judging" || there === "judging"
		? undefined
		: `Against ${parent}, the version it was built on: ${there}.`;

/** A mark's tooltip: `kind: can't tell. Score 47 %, confidence interval 34 to 60 %.` */
export const toldOf = (verdict: OverviewVerdict): string =>
	`${identifierOf(verdict.reading)}: ${resultOf(verdict).word}.${
		figureOf(verdict)
			? ` Score ${figureOf(verdict)}, confidence interval ${intervalWordsOf(verdict)}.`
			: ""
	}`;

const STANDING_TOLD: Record<string, string> = {
	better: "Better, beyond what chance would give.",
	worse: "Worse, beyond what chance would give.",
	"no loss seen": "No case got worse.",
	"no clear difference": "Inconclusive: no clear difference either way.",
	"too few cases": "Too few cases for a result.",
	tied: "The outputs were identical on every pair.",
	"not judged yet": "Not judged yet.",
};

/** What a result means, in one sentence. */
export const standingSentenceOf = (
	verdict: Pick<OverviewVerdict, "standing" | "guardrail">,
): string => STANDING_TOLD[standingTold(verdict)] ?? standingTold(verdict);

/** `17 Dec`. */
const dayOf = (at: string): string =>
	new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** `19 Dec, 20:18`. */
export const dayTimeOf = (at: string): string =>
	`${dayOf(at)}, ${new Date(at).toLocaleTimeString("en-GB", {
		hour: "2-digit",
		minute: "2-digit",
	})}`;

/** `18:52`, or with its day once that is over. */
export const sinceOf = (at: string, now: number): string =>
	dayOf(at) === dayOf(new Date(now).toISOString())
		? dayTimeOf(at).replace(/^.*, /, "")
		: dayTimeOf(at);

/** `now`, `12 min`, `3 h`, `yesterday`, then the day. */
export function lastWordsOf(at: string, now: number): string {
	const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes} min`;
	if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
	if (minutes < 48 * 60) return "yesterday";
	return dayOf(at);
}
