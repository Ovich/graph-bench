// The order an experiment's questions are numbered in, for the page's tables and the CLI's lines alike: "criterion 3" is
// the same one for the person and the agent.
import type { CriterionGrader } from "./rubric";

/** A question as its place is told. */
export interface PlacedQuestion {
	/** The step's outputs it is asked of. */
	nodes: readonly string[];
	grader: CriterionGrader;
	guardrail?: string | boolean | undefined;
}

export type QuestionBand =
	| "seen at the end"
	| "to improve"
	| "graded"
	| "must not get worse"
	| "graded, must not get worse"
	| "first asked";

/** The question that decides, of these: the first to improve, never one that must not get worse. */
export const decidingOf = <Question extends { guardrail?: unknown }>(
	questions: readonly Question[],
): Question | undefined => questions.find((each) => !each.guardrail);

/**
 * Questions in their bands, those with none left out: to improve, by step where they are asked at two, what one finally
 * sees first; the graded ones after them, on a scale of their own; what must not get worse apart, always; those first asked
 * last. Graded, the one that decides has its band first: all asked at one step, it is number 1 wherever they are numbered.
 */
export function questionsInBands<Question extends PlacedQuestion>(
	questions: readonly Question[],
	/** The step that gives the final answer, where it is not the one worked on. */
	final: string | undefined,
	isFirst: (each: Question) => boolean = () => false,
): { band: QuestionBand; questions: Question[] }[] {
	const inForce = questions.filter((each) => !isFirst(each));
	const isSeen = ({ nodes }: Question) =>
		final !== undefined && nodes.every((each) => each === final);
	const isAtTwo = inForce.some(isSeen) && !inForce.every(isSeen);
	const bandOf = (each: Question): QuestionBand => {
		if (isFirst(each)) return "first asked";
		if (each.grader === "single")
			return each.guardrail ? "graded, must not get worse" : "graded";
		if (each.guardrail) return "must not get worse";
		return isAtTwo && isSeen(each) ? "seen at the end" : "to improve";
	};
	const decides = decidingOf(inForce);
	const leading = !isAtTwo && decides !== undefined ? [bandOf(decides)] : [];
	const byBand = Map.groupBy(questions, bandOf);
	return [...new Set([...leading, ...IN_ORDER])].flatMap((band) => {
		const its = byBand.get(band);
		return its ? [{ band, questions: its }] : [];
	});
}

const IN_ORDER: readonly QuestionBand[] = [
	"seen at the end",
	"to improve",
	"graded",
	"must not get worse",
	"graded, must not get worse",
	"first asked",
];
