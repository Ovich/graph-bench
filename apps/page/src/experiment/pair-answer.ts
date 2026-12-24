// A pair's answer on one question, in the words every place of the page uses: who was picked, or each side's grade, yes or
// check; which side it leans to; what stands behind it.
import {
	type CriterionGrader,
	disagreedWordsOf,
	NOT_JUDGED,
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
	/** The side it leans to: the second version's, the first's, neither, not answered; of the same code twice, only that the
	 * two are not alike. */
	lean: "b" | "a" | "t" | "none" | "differs";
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

const sideTold = (
	value: number | undefined,
	grader: CriterionGrader,
	isFirst: boolean,
) => {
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

/** `Judges answered yes for replay 3.` */
function loneTold(grader: CriterionGrader, name: string, a: number): string {
	const said = sideTold(a, grader, true);
	if (grader === "programmatic") return `${said} in ${name}.`;
	return `Judges ${grader === "yes or no" ? `answered ${said} for ${name}` : `graded ${name} ${said}`}.`;
}

/** Each side's answer in a sentence: `85 % passed in original, 86 % in v6.`, `Judges graded original 3 of 5, v6 4 of 5.` */
function answersTold(
	grader: CriterionGrader,
	[a, b]: [string, string],
	[before, now]: [number | undefined, number | undefined],
): string {
	const one = sideTold(before, grader, true);
	const other = sideTold(now, grader, false);
	if (grader === "programmatic") return `${one} in ${a}, ${other} in ${b}.`;
	return grader === "yes or no"
		? `Judges answered ${one} for ${a}, ${other} for ${b}.`
		: `Judges graded ${a} ${one}, ${b} ${other}.`;
}

/** How a replay is named, by its place in its case. */
export const replayNameOf = (place: number): string => `replay ${place}`;

/** Two replays of the same code: neither better nor worse by it, only alike or not (runs-cases-waves#D18). */
export function replaysAnswerOf(
	reading: PairReadingSummary,
	replays: readonly number[],
): PairAnswer {
	const [one = "", other = ""] = replays.map(replayNameOf);
	if (!other) return loneAnswerOf(reading, one);
	const answer = pairAnswerOf(reading, one, other);
	const isApart = answer.lean === "a" || answer.lean === "b";
	return {
		...answer,
		lean: isApart ? "differs" : answer.lean,
		short: isApart ? "≠" : answer.lean === "t" ? "=" : answer.short,
	};
}

/** The replay left over: its own answer; what is asked of two side by side is not compared there (runs-cases-waves#D29). */
function loneAnswerOf(
	{ reading, grader, a }: PairReadingSummary,
	name: string,
): PairAnswer {
	const none = grader === "pairwise" ? "not compared" : NOT_JUDGED;
	const words = a === undefined ? none : answerWords(a, grader);
	return {
		words,
		short: a === undefined ? "–" : words,
		lean: a === undefined ? "none" : "t",
		isSplit: false,
		title: `${identifierOf(reading)}: ${a !== undefined ? loneTold(grader, name, a) : grader === "pairwise" ? "not compared. This criterion compares two replays, and this one has no second beside it." : none}`,
	};
}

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
