// The futility rule of a sequenced round (sequential-testing §2.5, D5, D23): after each wave, whether the version could
// still read better once every conversation is judged. It stops only when no completion of the conversations not yet
// judged passes the verdict's own "better" (verdicts.ts readAt, heldToSpread), or when a guard is breached whatever the
// rest gives (rule 5); so an early stop never changes a verdict, and saves replays only. Pure: handed what each case
// holds, it reads no record.
import { type CriterionGrader, valueReachOf } from "@graph-bench/contracts";
import { intervalOf, isClearlyMore, mean } from "./intervals";

/** A pairwise case as a wave leaves it: each judged pair's p (2 · the version's share over both orders − 1), of its `pairs`. */
export interface PairsHeld {
	/** Its final pair count: the draws the original holds, up to the replays asked. */
	pairs: number;
	/** p of each pair judged: a failed version replay −1, a pair settled identical 0. */
	judged: readonly number[];
}

/** A graded case as a wave leaves it: the version's raw grades known, of its `samples`, and the original's mean grade. */
export interface GradesHeld {
	/** Its final sample count on the version's side. */
	samples: number;
	/** Each version sample graded: a failed replay at the lowest grade. */
	grades: readonly number[];
	/** The original's mean grade on the case, fully known from `start`. */
	originalMean: number;
}

/** One question as a wave leaves it: by conversation, its cases. */
export type QuestionHeld = {
	name: string;
	guardrail?: boolean;
	/** The original's band around no change, the A/A self-check's spread (C3-5; a win rate for pairwise); none without one. */
	spread?: { low: number; high: number };
} & (
	| { grader: "pairwise"; conversations: readonly (readonly PairsHeld[])[] }
	| {
			grader: Exclude<CriterionGrader, "pairwise">;
			conversations: readonly (readonly GradesHeld[])[];
	  }
);

/** The bar "better" is read at. */
export interface FutilityBar {
	confidence: number;
	least: number;
}

/** Why a round stops after a wave. */
export type FutilityStop =
	| { why: "futility" }
	| { why: "guard"; guard: string };

/** Errs toward going on: a value this close to 0 still counts as one that could end up. */
const TOLERANCE = 1e-9;
/** How far each ternary search narrows its segment. */
const SEARCH_WIDTH = 1e-9;
/** A win rate's variance widened as `winRateOf` widens it (intervals.ts WIN_RATE_WIDER). */
const WIN_RATE_WIDER = 0.2;

/** The values one conversation's final result can still take. */
type Reach = { lo: number; hi: number };

/** A question read in its verdict's own units: each conversation's reach, how its interval widens, its allowed region. */
interface Reading {
	reaches: Reach[];
	wider: number;
	/** The A/A spread in the reaches' units, its bounds finite; none: no restriction. */
	spread?: { low: number; high: number };
}

/** The bar now: each of the wave comparison's and one recomputed now at its lower, so a version deleted mid-round stays safe. */
export const futilityBarOf = (
	current: FutilityBar,
	recomputed: FutilityBar,
): FutilityBar => ({
	confidence: Math.min(current.confidence, recomputed.confidence),
	least: Math.min(current.least, recomputed.least),
});

/** A conversation's reach as the mean of its cases', those with nothing to count left out; none when none counts. */
function conversationReach<Held>(
	cases: readonly Held[],
	caseReach: (held: Held) => Reach | undefined,
): Reach | undefined {
	const reaches = cases.flatMap((held) => caseReach(held) ?? []);
	if (!reaches.length) return undefined;
	return {
		lo: mean(reaches.map(({ lo }) => lo)),
		hi: mean(reaches.map(({ hi }) => hi)),
	};
}

/** A pairwise case's mean p, each pair not judged yet anywhere from −1 to 1. */
function pairsReach({ pairs, judged }: PairsHeld): Reach | undefined {
	if (pairs <= 0) return undefined;
	const sum = judged.reduce((total, p) => total + p, 0);
	const unknown = pairs - judged.length;
	return { lo: (sum - unknown) / pairs, hi: (sum + unknown) / pairs };
}

/** The raw grade scale a graded question's samples range over: 1 to 5, or 0 to 1. */
const gradeScaleOf = (grader: CriterionGrader) => {
	const least = grader === "single" ? 1 : 0;
	return { least, most: least + valueReachOf(grader) };
};

/** A graded case's raw delta, each sample not graded yet anywhere on the scale. */
const gradesReach =
	(scale: { least: number; most: number }) =>
	({ samples, grades, originalMean }: GradesHeld): Reach | undefined => {
		if (samples <= 0) return undefined;
		const sum = grades.reduce((total, grade) => total + grade, 0);
		const unknown = samples - grades.length;
		return {
			lo: (sum + unknown * scale.least) / samples - originalMean,
			hi: (sum + unknown * scale.most) / samples - originalMean,
		};
	};

const finiteSpread = (low: number, high: number) =>
	Number.isFinite(low) && Number.isFinite(high) ? { low, high } : undefined;

function readingOf(question: QuestionHeld): Reading {
	const { spread } = question;
	if (question.grader === "pairwise")
		return {
			reaches: question.conversations.flatMap(
				(cases) => conversationReach(cases, pairsReach) ?? [],
			),
			wider: WIN_RATE_WIDER,
			// a win rate r is the delta 2r − 1
			...(spread && {
				spread: finiteSpread(2 * spread.low - 1, 2 * spread.high - 1),
			}),
		};
	const caseReach = gradesReach(gradeScaleOf(question.grader));
	return {
		reaches: question.conversations.flatMap(
			(cases) => conversationReach(cases, caseReach) ?? [],
		),
		wider: 0,
		...(spread && { spread: finiteSpread(spread.low, spread.high) }),
	};
}

/** The completion water-filled at θ: each conversation as near θ as its reach lets it. */
const filledAt = (reaches: readonly Reach[], theta: number): number[] =>
	reaches.map(({ lo, hi }) => Math.min(hi, Math.max(lo, theta)));

/** Where the mean of the completions water-filled crosses `target`: the θ just below and just at it, m rising with θ. */
function crossingOf(
	reaches: readonly Reach[],
	target: number,
	[from, to]: [number, number],
): [number, number] | undefined {
	const meanAt = (theta: number) => mean(filledAt(reaches, theta));
	if (meanAt(to) < target || meanAt(from) > target) return undefined;
	let [below, above] = [from, to];
	for (let step = 0; step < 100 && above - below > 1e-15; step++) {
		const middle = (below + above) / 2;
		if (meanAt(middle) < target) below = middle;
		else above = middle;
	}
	return [below, above];
}

/**
 * The best interval low any completion inside the reaches can have with its mean in the allowed region, or −∞ when none
 * can. Water-filling keeps the mean and never adds variance, so θ alone is searched; between breakpoints the low is
 * concave in θ: each segment is searched ternary, and every breakpoint and spread crossing is evaluated.
 */
export function bestLowOf(reading: Reading, confidence: number): number {
	const { reaches, wider, spread } = reading;
	if (!reaches.length) return Number.NEGATIVE_INFINITY;
	const lowAt = (theta: number) =>
		intervalOf(filledAt(reaches, theta), 1, confidence, wider).low;
	const meanAt = (theta: number) => mean(filledAt(reaches, theta));
	const isAllowed = (theta: number) =>
		!spread || meanAt(theta) <= spread.low || meanAt(theta) >= spread.high;
	const breakpoints = reaches.flatMap(({ lo, hi }) => [lo, hi]);
	const range: [number, number] = [
		Math.min(...breakpoints),
		Math.max(...breakpoints),
	];
	// the last θ whose mean is at the spread's low, and the first at its high: both in the closed region
	const crossings = spread
		? [
				crossingOf(reaches, spread.low, range)?.[0],
				crossingOf(reaches, spread.high, range)?.[1],
			].flatMap((theta) => (theta === undefined ? [] : [theta]))
		: [];
	const points = [...new Set([...breakpoints, ...crossings])].sort(
		(one, other) => one - other,
	);
	const searched = points.slice(1).flatMap((to, at) => {
		const from = points[at] as number;
		return isAllowed((from + to) / 2) ? [peakOf(lowAt, from, to)] : [];
	});
	return Math.max(
		Number.NEGATIVE_INFINITY,
		...[...points, ...searched].filter(isAllowed).map(lowAt),
	);
}

/** Where a function concave on [from, to] peaks, by ternary search. */
function peakOf(
	valueAt: (theta: number) => number,
	from: number,
	to: number,
): number {
	let [low, high] = [from, to];
	while (high - low > SEARCH_WIDTH) {
		const [one, other] = [low + (high - low) / 3, high - (high - low) / 3];
		if (valueAt(one) < valueAt(other)) low = one;
		else high = other;
	}
	return (low + high) / 2;
}

/** Whether some completion of the conversations not yet judged reads this question better at the bar. */
export function isBetterReachable(
	question: QuestionHeld,
	bar: FutilityBar,
): boolean {
	const reading = readingOf(question);
	if (reading.reaches.length < bar.least) return false;
	return bestLowOf(reading, bar.confidence) > -TOLERANCE;
}

/**
 * Whether a guard is breached whatever the rest gives: the conversations certainly down against all the others counted as
 * up, the sign test (rule 5) rising with those down and falling with those up.
 */
export function isGuardBreached(question: QuestionHeld): boolean {
	const { reaches } = readingOf(question);
	const down = reaches.filter(({ hi }) => hi < -TOLERANCE).length;
	return isClearlyMore(down, reaches.length - down);
}

/**
 * Whether a round stops after this wave, and why: a guard breached whatever the rest gives vetoes the version; else it
 * stops when there is a better question and none of them can be reached. Never a stop for success.
 */
export function futilityStopOf(
	questions: readonly QuestionHeld[],
	bar: FutilityBar,
): FutilityStop | undefined {
	const breached = questions.find(
		(question) => question.guardrail && isGuardBreached(question),
	);
	if (breached) return { why: "guard", guard: breached.name };
	const better = questions.filter((question) => !question.guardrail);
	return better.length &&
		better.every((question) => !isBetterReachable(question, bar))
		? { why: "futility" }
		: undefined;
}
