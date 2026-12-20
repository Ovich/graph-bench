// The questions behind a version's panel: what each name stands for, and how its answers stand, none yet included.
import type {
	ComparisonDetail,
	CriterionVerdict,
	RubricCriterion,
} from "@graph-bench/contracts";

/** The questions a comparison asked, by name; those first asked under the name they are read by beside the ones in force. */
export function questionsOf({
	experiment: { rubric, rubrics },
	comparison,
}: ComparisonDetail): Map<string, RubricCriterion> {
	const asked = rubrics.find(({ n }) => n === comparison?.rubric) ?? rubric;
	return new Map([
		...(rubrics[0]?.criteria ?? []).map(
			(each) => [`${each.name} (first)`, each] as const,
		),
		...asked.criteria.map((each) => [each.name, each] as const),
	]);
}

/** Every question with what its judges said, or will: none was asked of a version only replayed. */
export const verdictsOf = ({
	comparison,
	experiment,
}: ComparisonDetail): CriterionVerdict[] =>
	comparison?.verdicts ??
	experiment.rubric.criteria.map(({ name, grader, nodes, guardrail }) => ({
		reading: name,
		grader,
		nodes,
		answered: { count: 0, of: 0 },
		n: 0,
		cases: 0,
		needed: 0,
		moved: { up: 0, down: 0 },
		standing: "not judged yet",
		...(guardrail ? { guardrail: "not checked" } : {}),
		deltas: [],
	}));

/** Every answer on it is in: before that it has no result, no score and no interval. */
export const isWhole = ({ answered, standing }: CriterionVerdict): boolean =>
	standing !== "not judged yet" && answered.count >= answered.of;
