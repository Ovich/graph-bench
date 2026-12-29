// The questions behind a version's panel: what each name stands for, the groups they stand in wherever they are listed, and
// how each one's answers stand, none yet included.
import type {
	ComparisonDetail,
	CriterionGrader,
	CriterionVerdict,
	ExperimentState,
	RubricCriterion,
} from "@graph-bench/contracts";
import type { GridGroup } from "../lib/data-grid";
import { finalStepOf, isAskedAt } from "./steps";
import { isOnEarlierRubric } from "./verdict-figures";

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

const toCome = ({
	name,
	grader,
	nodes,
	guardrail,
}: RubricCriterion): CriterionVerdict => ({
	reading: name,
	grader,
	nodes,
	answered: { count: 0, of: 0 },
	n: 0,
	cases: 0,
	moved: { up: 0, down: 0 },
	standing: "not judged yet",
	...(guardrail ? { guardrail } : {}),
	deltas: [],
});

/** The questions added since these judges answered, while the experiment runs: none of them has a result here yet. */
const addedSince = ({
	comparison,
	experiment: { phase, rubric },
}: ComparisonDetail): RubricCriterion[] =>
	phase === "running" && comparison && isOnEarlierRubric(comparison)
		? rubric.criteria.filter(
				({ name }) =>
					!comparison.verdicts.some(({ reading }) => reading === name),
			)
		: [];

const ADDED_SINCE = "Added since";

/** What the table of results shows: every question asked, then those added since, for what they are: to come. */
export function resultRowsOf(detail: ComparisonDetail) {
	const added = addedSince(detail);
	const names = new Set(added.map(({ name }) => name));
	return {
		groups: [
			...questionGroupsOf(detail),
			...(added.length ? [{ name: ADDED_SINCE, rows: added.map(toCome) }] : []),
		],
		questions: new Map([
			...questionsOf(detail),
			...added.map((each) => [each.name, each] as const),
		]),
		rowOf: ({ reading }: CriterionVerdict) =>
			names.has(reading) ? { isToCome: true } : {},
	};
}

/** Every question with what its judges said, or will: none was asked of a version only replayed. */
export function verdictsOf({
	comparison,
	experiment,
}: ComparisonDetail): CriterionVerdict[] {
	const { criteria } = experiment.rubric;
	if (!comparison) return criteria.map(toCome);
	if (!comparison.selfCheck) return comparison.verdicts;
	// the original against itself breaks no guard: its questions stand in the groups they have for every version
	const guards = criteria.filter((each) => each.guardrail);
	return comparison.verdicts.map((verdict) =>
		guards.some(({ name }) => name === verdict.reading)
			? { ...verdict, guardrail: true }
			: verdict,
	);
}

/** The question that decides, of these: the first to improve, never one that must not get worse. */
export const decidingOf = <Row extends { guardrail?: unknown }>(
	questions: readonly Row[],
): Row | undefined => questions.find((each) => !each.guardrail);

/** The question a version is told by. */
export const mainQuestionOf = (detail: ComparisonDetail): string | undefined =>
	decidingOf(verdictsOf(detail))?.reading;

/** Its cases read in the order of the table of results, by the questions' numbers (F2). */
export function decidingFirst(detail: ComparisonDetail): ComparisonDetail {
	const numbers = numbersOf(detail);
	const numberOf = ({ reading }: { reading: string }) =>
		numbers.get(reading) ?? numbers.size + 1;
	const inOrder = <Read extends { reading: string }>(all: Read[]): Read[] =>
		[...all].sort((one, other) => numberOf(one) - numberOf(other));
	return {
		...detail,
		pairs: detail.pairs.map((each) => ({
			...each,
			readings: inOrder(each.readings),
		})),
		cases: detail.cases.map((each) => ({
			...each,
			deltas: inOrder(each.deltas),
		})),
	};
}

/** The band of the questions a version is to be better on. */
export const TO_IMPROVE = "To improve";

const MUST_NOT_WORSEN = "Must not get worse";

/** The bands of graded questions: their figures are grades, never scores. */
export const GRADED = "Graded 1 to 5";
const GRADED_GUARDS = `${GRADED}, must not get worse`;
export const isGradedBand = ({ name }: { name?: unknown }): boolean =>
	name === GRADED || name === GRADED_GUARDS;

/**
 * Questions in their groups, each named: what must not get worse apart, always; the others, to improve, by step where they
 * are asked at two, what one finally sees first; the graded ones after them, on a scale of their own; those first asked last.
 * Graded, the one that decides has its group first: all asked at one step, it is number 1 wherever they are numbered.
 * Questions all to improve need no group's name.
 */
export function groupsOf<
	Row extends {
		nodes: string[];
		grader: CriterionGrader;
		guardrail?: string | boolean | undefined;
	},
>(
	questions: readonly Row[],
	steps: Pick<ExperimentState, "workOn" | "final">,
	isFirst: (each: Row) => boolean = () => false,
): GridGroup<Row>[] {
	const final = finalStepOf(steps);
	const inForce = questions.filter((each) => !isFirst(each));
	const seen = inForce.filter((each) => isAskedAt(final, each));
	const isAtTwo = seen.length > 0 && seen.length < inForce.length;
	const isGraded = ({ grader }: Row) => grader === "single";
	const graded = inForce.filter(isGraded);
	const scored = inForce.filter((each) => !isGraded(each));
	const toWin = scored.filter(({ guardrail }) => !guardrail);
	const groups: GridGroup<Row>[] = [
		...(isAtTwo
			? [
					{
						name: "What you see",
						rows: toWin.filter((each) => seen.includes(each)),
					},
					{
						name: TO_IMPROVE,
						rows: toWin.filter((each) => !seen.includes(each)),
					},
				]
			: [{ name: TO_IMPROVE, rows: toWin }]),
		{ name: GRADED, rows: graded.filter(({ guardrail }) => !guardrail) },
		{
			name: MUST_NOT_WORSEN,
			rows: scored.filter(({ guardrail }) => guardrail),
		},
		{
			name: GRADED_GUARDS,
			rows: graded.filter(({ guardrail }) => guardrail),
		},
		{ name: "As first asked", rows: questions.filter(isFirst) },
	];
	const decides = decidingOf(inForce);
	const leads = ({ rows }: GridGroup<Row>) =>
		!isAtTwo && decides !== undefined && rows.includes(decides);
	const held = groups
		.filter(({ rows }) => rows.length)
		.sort((one, other) => Number(leads(other)) - Number(leads(one)));
	return held.length === 1 && held[0]?.rows === toWin
		? [{ rows: toWin }]
		: held;
}

/** Every question in the groups its table shows: what is to improve needs no name over it, it comes first. */
export function questionGroupsOf(
	detail: ComparisonDetail,
): GridGroup<CriterionVerdict>[] {
	const [first, ...others] = groupsOf(
		verdictsOf(detail),
		detail.experiment,
		({ reading }) => detail.firstAsked?.includes(reading) ?? false,
	);
	if (!first) return [];
	return [first.name === TO_IMPROVE ? { rows: first.rows } : first, ...others];
}

/** Each question's number, its place in the table of results: what a column of the cases is headed by. */
export const numbersOf = (
	detail: ComparisonDetail,
): ReadonlyMap<string, number> =>
	new Map(
		questionGroupsOf(detail)
			.flatMap(({ rows }) => rows)
			.map(({ reading }, at) => [reading, at + 1]),
	);
