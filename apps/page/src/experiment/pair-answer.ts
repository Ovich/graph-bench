// A pair's answer on one question, in the words every place of the page uses: who was picked, or each side's grade, yes or
// check; which side it leans to; what stands behind it.
import type {
	CriterionGrader,
	PairReadingSummary,
} from "@graph-bench/contracts";
import { answerWords } from "./answer-words";
import { identifierOf } from "./criterion-name";

export interface PairAnswer {
	/** `v7`, `original`, `tie`; `5 · 4`; `✓ · ✕`. */
	words: string;
	/** The side it leans to: the second version's, the first's, neither, not answered. */
	lean: "b" | "a" | "t" | "none";
	/** The judges picked differently with the outputs shown one way round and the other. */
	isSplit: boolean;
	title: string;
}

const gradeWords = (value: number | undefined, grader: CriterionGrader) =>
	value === undefined ? "–" : answerWords(value, grader);

const leanBy = (apart: number) => (apart > 0 ? "b" : apart < 0 ? "a" : "t");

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
			lean,
			isSplit,
			title: [
				identifierOf(reading),
				`${b} picked in ${Math.round(bShare * 100)} % of the judgings`,
				...(isSplit
					? ["the judges picked differently one way round and the other"]
					: []),
			].join(" · "),
		};
	}
	const [before, now] = [gradeWords(on.a, grader), gradeWords(on.b, grader)];
	return {
		words: `${before} · ${now}`,
		lean:
			on.a === undefined || on.b === undefined ? "none" : leanBy(on.b - on.a),
		isSplit: false,
		title: `${identifierOf(reading)} · ${a} ${before} · ${b} ${now}`,
	};
}
