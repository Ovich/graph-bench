// A pair's answer on one question, in the words every place of the page uses: who was picked, or each side's grade, yes or
// check; which side it leans to; what stands behind it.
import {
	type CriterionGrader,
	orderPicksOf,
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
	/** The judges picked differently with the outputs shown one way round and the other. */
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

/** What judges picked in the two orders the outputs were shown in, as a reader says it; split, each order named as the
 * CLI names it (T146), so a reader sees whether the judge favours the first slot or the second. */
function picksTold(
	b: number,
	a: string,
	bName: string,
	isSplit: boolean,
	orders: PairReadingSummary["orders"],
): string {
	const named = (share: number) =>
		share > 0.5 ? bName : share < 0.5 ? a : "a tie";
	if (!isSplit)
		return b === 1 || b === 0
			? `Judges preferred ${named(b)} in both orders.`
			: b === 0.5
				? "Judges called it a tie in both orders."
				: `Judges preferred ${named(b)} more often than ${b > 0.5 ? a : bName}.`;
	const picks = orderPicksOf({ orders }, a, bName);
	if (picks)
		return `Order changed the pick: ${bName} shown first: ${picks.bFirst} · ${bName} shown second: ${picks.bSecond}. Not reliable.`;
	const [one, other] =
		b === 0.5 ? [bName, a] : b > 0.5 ? [bName, "a tie"] : [a, "a tie"];
	return `Judges changed their pick when the two outputs were swapped: ${one} in one order, ${other} in the other. Not reliable.`;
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
			title: `${identifierOf(reading)}: ${picksTold(bShare, a, b, isSplit, on.orders)}`,
		};
	}
	const [before, now] = [gradeWords(on.a, grader), gradeWords(on.b, grader)];
	return {
		words: `${before} → ${now}`,
		short: changeWords(on.a, on.b, grader),
		lean:
			on.a === undefined || on.b === undefined ? "none" : leanBy(on.b - on.a),
		isSplit: false,
		title: `${identifierOf(reading)}: ${answersTold(grader, [a, b], [on.a, on.b])}`,
	};
}
