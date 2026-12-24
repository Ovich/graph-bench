// A pair's answer on one question, in the words every place of the page uses: who was picked, or each side's grade, yes or
// check; which side it leans to; what stands behind it.
import {
	type CriterionGrader,
	disagreedWordsOf,
	type PairReadingSummary,
	valueReachOf,
} from "@graph-bench/contracts";
import { answerWords } from "./answer-words";
import { identifierOf } from "./criterion-name";

export interface PairAnswer {
	/** `v7`, `original`, `tie`; the first version's then the second's: `4 → 5`, `✓ → ✕`. */
	words: string;
	/** The same where cells are narrow: a pick as `▲` (the second version), `▼` (the first) or `=`; an answer as the second
	 * side's change on the first, in its own points: `+15`, `−1`. */
	short: string;
	/** The side it leans to: the second version's, the first's, neither, not answered. */
	lean: "b" | "a" | "t" | "none";
	/** The pair's two judgments disagreed. */
	isSplit: boolean;
	title: string;
}

const gradeWords = (value: number | undefined, grader: CriterionGrader) =>
	value === undefined ? "–" : answerWords(value, grader);

const PICK_MARKS = { b: "▲", a: "▼", t: "=" } as const;

/** `+15` percentage points, `−1` grade point; `–` without both sides. */
function changeWords(
	before: number | undefined,
	now: number | undefined,
	grader: CriterionGrader,
): string {
	if (before === undefined || now === undefined) return "–";
	const change =
		valueReachOf(grader) === 1
			? Math.round((now - before) * 100)
			: Number((now - before).toFixed(1));
	return change > 0 ? `+${change}` : String(change).replace(/^-/, "−");
}

const leanBy = (apart: number) => (apart > 0 ? "b" : apart < 0 ? "a" : "t");

/** What judges picked in the pair's two judgments, as a reader says it; where they disagreed, the two picks in the words
 * the CLI says (T146). */
function picksTold(
	summary: Pick<PairReadingSummary, "bShare" | "ordersDisagree" | "orders">,
	a: string,
	bName: string,
): string {
	const disagreed = disagreedWordsOf(summary, a, bName);
	if (disagreed) return `${disagreed}. Not reliable.`;
	const b = summary.bShare ?? 0.5;
	const named = (share: number) =>
		share > 0.5 ? bName : share < 0.5 ? a : "a tie";
	return b === 1 || b === 0
		? `Judges preferred ${named(b)} in both judgments.`
		: b === 0.5
			? "Judges called it a tie in both judgments."
			: `Judges preferred ${named(b)} more often than ${b > 0.5 ? a : bName}.`;
}

/** Each side's answer in a sentence: `85 % passed in original, 86 % in v6.`, `Judges graded original 3 of 5, v6 4 of 5.` */
function answersTold(
	grader: CriterionGrader,
	[a, b]: [string, string],
	[before, now]: [number | undefined, number | undefined],
): string {
	const part = (value: number | undefined, isFirst: boolean) => {
		if (value === undefined) return "no answer";
		if (grader === "programmatic")
			return value === 1
				? "passed"
				: value === 0
					? "failed"
					: `${Math.round(value * 100)} %${isFirst ? " passed" : ""}`;
		if (grader === "yes or no")
			return value === 1 || value === 0
				? answerWords(value, grader)
				: `yes in ${Math.round(value * 100)} %`;
		return `${answerWords(value, grader)} of 5`;
	};
	const [one, other] = [part(before, true), part(now, false)];
	if (grader === "programmatic") return `${one} in ${a}, ${other} in ${b}.`;
	return grader === "yes or no"
		? `Judges answered ${one} for ${a}, ${other} for ${b}.`
		: `Judges graded ${a} ${one}, ${b} ${other}.`;
}

/** Two of the original's replays judged against each other, neither one better by its name: which picked, their numbers in
 * the title. */
export function replaysAnswerOf(
	reading: PairReadingSummary,
	[first, second]: readonly number[],
): PairAnswer {
	const answer = pairAnswerOf(reading, `replay ${first}`, `replay ${second}`);
	return reading.bShare === undefined
		? answer
		: { ...answer, words: REPLAY_PICKED[answer.lean] };
}

/** What a cell says of two replays: as wide whatever their numbers. */
export const REPLAY_PICKED = {
	b: "one",
	a: "the other",
	t: "tie",
	none: "",
} as const;

export function pairAnswerOf(
	{ reading, grader, bShare, ...on }: PairReadingSummary,
	a: string,
	b: string,
): PairAnswer {
	if (bShare !== undefined) {
		const lean = leanBy(bShare - 0.5);
		const isSplit = on.ordersDisagree === true;
		return {
			words: { b, a, t: "tie" }[lean],
			short: PICK_MARKS[lean],
			lean,
			isSplit,
			title: `${identifierOf(reading)}: ${picksTold({ bShare, ...on }, a, b)}`,
		};
	}
	const [before, now] = [gradeWords(on.a, grader), gradeWords(on.b, grader)];
	const isUnanswered = on.a === undefined && on.b === undefined;
	return {
		words: isUnanswered ? "—" : `${before} → ${now}`,
		short: changeWords(on.a, on.b, grader),
		lean:
			on.a === undefined || on.b === undefined ? "none" : leanBy(on.b - on.a),
		isSplit: false,
		title: `${identifierOf(reading)}: ${answersTold(grader, [a, b], [on.a, on.b])}`,
	};
}
