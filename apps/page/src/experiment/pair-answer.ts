// A pair's answer on one question, in the words every place of the page uses: who was picked, or each side's grade, yes or
// check; which side it leans to; what stands behind it.
import {
	type CriterionGrader,
	disagreedWordsOf,
	NOT_JUDGED,
	type PairReadingSummary,
} from "@graph-bench/contracts";
import { answerWords } from "./answer-words";
import { identifierOf } from "./criterion-name";

export interface PairAnswer {
	/** `better`, `worse`, `same`, the second version against the first; of two replays of the same code, the one the judges
	 * found better, by its name; else the first version's answer, then the second's: `4 → 5`, `✓ → ✕`. */
	words: string;
	/** The same in a cell of the cases, a sign an answer: `↑`, `↓`, `=`, `Y → N`; `≠`, two replays of the same code apart. */
	short: string;
	/** The side it leans to: the second version's, the first's, neither, not answered; of the same code twice, only that the
	 * two are not alike. */
	lean: "b" | "a" | "t" | "none" | "differs";
	/** The pair's two judgments disagreed. */
	isSplit: boolean;
	title: string;
}

/** What judges say of the version read, by the side they lean to. */
export const PICKED = { b: "better", a: "worse", t: "same" } as const;

/** The same as a sign: up better, down worse. */
const SIGN = { b: "↑", a: "↓", t: "=" } as const;

/** `yes` as `Y`; a mark, a grade and a share as they are. */
const shortOf = (words: string): string =>
	/^[a-z]+$/.test(words) ? words.slice(0, 1).toUpperCase() : words;

const gradeWords = (value: number | undefined, grader: CriterionGrader) =>
	value === undefined ? "–" : answerWords(value, grader);

const leanBy = (apart: number) => (apart > 0 ? "b" : apart < 0 ? "a" : "t");

/** What judges answered, asked twice, as a reader says it; where they disagree, the two answers in the words the CLI says
 * (T146). */
function picksTold(
	summary: Pick<PairReadingSummary, "bShare" | "ordersDisagree" | "orders">,
	a: string,
	bName: string,
): string {
	const disagreed = disagreedWordsOf(summary, a, bName);
	if (disagreed) return `${disagreed}. Not reliable.`;
	const b = summary.bShare ?? 0.5;
	const [better, other] = b > 0.5 ? [bName, a] : [a, bName];
	return b === 0.5
		? "Judges found the two the same, both times."
		: `Judges found ${better} better${b === 1 || b === 0 ? ", both times" : ` more often than ${other}`}.`;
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
	const answer = pairAnswerOf(reading, one, other, ", ");
	const isApart = answer.lean === "a" || answer.lean === "b";
	const isNamed = isApart && reading.bShare !== undefined;
	return {
		...answer,
		...(isNamed
			? { words: answer.lean === "b" ? other : one, short: "≠" }
			: {}),
		lean: isApart ? "differs" : answer.lean,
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
		short: a === undefined ? "–" : shortOf(words),
		lean: a === undefined ? "none" : "t",
		isSplit: false,
		title: `${identifierOf(reading)}: ${a !== undefined ? loneTold(grader, name, a) : grader === "pairwise" ? "not compared. This criterion compares two replays, and this one has no second beside it." : none}`,
	};
}

export function pairAnswerOf(
	{ reading, grader, bShare, ...on }: PairReadingSummary,
	a: string,
	b: string,
	/** What stands between the two answers: of the same code twice, neither comes first. */
	between = " → ",
): PairAnswer {
	if (bShare !== undefined) {
		const lean = leanBy(bShare - 0.5);
		const isSplit = on.ordersDisagree === true;
		return {
			words: PICKED[lean],
			short: SIGN[lean],
			lean,
			isSplit,
			title: `${identifierOf(reading)}: ${picksTold({ bShare, ...on }, a, b)}`,
		};
	}
	const [before, now] = [gradeWords(on.a, grader), gradeWords(on.b, grader)];
	const isUnanswered = on.a === undefined && on.b === undefined;
	return {
		words: isUnanswered ? "—" : `${before}${between}${now}`,
		short: isUnanswered ? "—" : `${shortOf(before)}${between}${shortOf(now)}`,
		lean:
			on.a === undefined || on.b === undefined ? "none" : leanBy(on.b - on.a),
		isSplit: false,
		title: `${identifierOf(reading)}: ${answersTold(grader, [a, b], [on.a, on.b])}`,
	};
}
