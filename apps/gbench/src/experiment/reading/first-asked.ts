// The questions as they were first asked, beside those in force: a version is confirmed on the held-back conversations once,
// by both, so that questions that changed on the way cannot turn a result without it being said. One look reads both.
import type {
	ComparisonState,
	CriterionVerdict,
	RubricCriterion,
} from "@graph-bench/contracts";
import { type Confirmation, confirmationOf } from "../../compare/reading";
import type { ExperimentSetup } from "../../records/reader";

/** No question of a file has a name like this. */
const FIRST = " (first)";

export const isFirstAsked = (name: string): boolean => name.endsWith(FIRST);

const firstOf = ({ rubrics }: ExperimentSetup): RubricCriterion[] =>
	rubrics && rubrics.length > 1 ? (rubrics[0]?.criteria ?? []) : [];

/**
 * A question as it is read now (T55): through the reader in force for its name, else for its nodes, its program with it;
 * none, the default reading. A question's first wording never brings back the reader it had then. A check is its own.
 */
function readNow(
	now: readonly RubricCriterion[],
	question: RubricCriterion,
): RubricCriterion {
	if (question.grader === "programmatic") return question;
	const { reader: _, program: __, ...words } = question;
	const { reader, program } =
		now.find((each) => each.name === question.name) ??
		now.find(
			(each) =>
				each.grader !== "programmatic" &&
				Bun.deepEquals(each.nodes, question.nodes),
		) ??
		{};
	return {
		...words,
		...(reader ? { reader } : {}),
		...(reader && program ? { program } : {}),
	};
}

/** The first questions that are asked otherwise now, or no more, under names of their own; a reader alone changes none. */
export function changedSince(setup: ExperimentSetup): RubricCriterion[] {
	const now = setup.rubric.criteria;
	const byName = new Map(now.map((each) => [each.name, each]));
	return firstOf(setup)
		.map((each) => readNow(now, each))
		.filter((each) => !Bun.deepEquals(each, byName.get(each.name)))
		.map((each) => ({ ...each, name: `${each.name}${FIRST}` }));
}

/** What the first questions alone say of the version, read from the comparison that asked both; none while they hold. */
export function underFirst(
	setup: ExperimentSetup,
	{ verdicts }: Pick<ComparisonState, "verdicts">,
): Confirmation | undefined {
	const changed = new Set(changedSince(setup).map(({ name }) => name));
	if (!changed.size) return undefined;
	const found = firstOf(setup).flatMap(({ name }): CriterionVerdict[] => {
		const asked = changed.has(`${name}${FIRST}`) ? `${name}${FIRST}` : name;
		return verdicts
			.filter(({ reading }) => reading === asked)
			.map((each) => ({ ...each, reading: name }));
	});
	// those a version was to win on: what it was judged better on then, nobody asked
	return confirmationOf(
		found.filter(({ guardrail }) => !guardrail),
		found,
	);
}
