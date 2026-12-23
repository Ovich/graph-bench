// How sure a comparison must be before it says better or worse, fixed at its draw (an earlier verdict is never read again):
// 95 %; stricter where a "better" would come by chance more often: at each later look at the test cases, at each judging
// again of the same samples, and over the versions tried when no conversation is held back to confirm on. The fewest cases follow.
import {
	CONFIDENCE,
	leastCasesAt,
	tuningConfidence,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import type {
	ComparisonRecord,
	ComparisonSetup,
	DrawnPair,
	Records,
} from "../records";
import type { Asked } from "./comparison-for";
import { drawnPairs } from "./drawn-pairs";
import { isByJudge } from "./judge-files";

type BarAsked = Pick<Asked, "experiment" | "set" | "a" | "b" | "samples"> & {
	/** The cases read, by name. */
	cases: readonly string[];
};

type Bar = Pick<
	ComparisonSetup,
	"confidence" | "least" | "tried" | "look" | "lookedIn" | "judging" | "rubric"
>;

type ReadForBar = Pick<Records, "comparisons" | "cases">;

/** The looks any experiment took at one of these recorded inputs held back as test cases. */
export function looksBefore(
	records: ReadForBar,
	{ cases }: Pick<BarAsked, "cases">,
) {
	const inputOf = (name: string) => {
		const found = records.cases.get(name);
		return found ? Cases.inputOf(found) : name;
	};
	const inputs = new Set(cases.map(inputOf));
	return records.comparisons
		.onTest()
		.filter(({ setup }) =>
			[...new Set(setup.pairs.map((pair) => pair.case))].some((name) =>
				inputs.has(inputOf(name)),
			),
		);
}

/**
 * The comparisons of the same versions that gave these cases a chance already: on fresh samples, each try at confirming
 * the version; else those whose judges read one of these samples, by a criterion of this one, under this rubric; one that
 * a later one holds whole, cases or replays added, was judged no second time.
 */
function judgingsBefore(
	records: ReadForBar,
	{ experiment, set, a, b, samples }: BarAsked,
) {
	if (a === b) return [];
	const read = new Set(samples.b.map(({ id }) => id));
	const byJudges = experiment.criteria
		.filter((each) => each.grader !== "programmatic")
		.map((each) => each.name);
	const of = records.comparisons
		.of(experiment.n)
		.filter(({ setup }) => setup.a === a && setup.b === b);
	if (set === "fresh") return of.filter(({ setup }) => setup.set === "fresh");
	const drawn = of.filter(
		({ n, setup }) =>
			!setup.set &&
			// T49: one judged before whole reads, asked again, gave them no chance that counts
			setup.wholeReads === true &&
			setup.rubric === experiment.rubric &&
			setup.criteria.some((each) => byJudges.includes(each.name)) &&
			setup.pairs.some((pair) => read.has(pair.b)) &&
			records.comparisons.judgements(n).some(isByJudge),
	);
	// the pairs there are now are those one drawn already holds, until the replays still to come are in
	const now = drawnPairs(samples.a, samples.b, false);
	const pairs = drawn.map(({ setup }) => setup.pairs);
	return drawn.filter(
		(_, at) =>
			!isHeldBy(now, pairs[at]) &&
			!pairs.slice(at + 1).some((later) => isGrownTo(later, pairs[at])),
	);
}

type Sides = Pick<DrawnPair, "a" | "b">;

const isHeldBy = (later: readonly Sides[], before: readonly Sides[] = []) => {
	const there = new Set(later.map(({ a, b }) => `${a}\n${b}`));
	return before.every(({ a, b }) => there.has(`${a}\n${b}`));
};

/** The same pairs, beside others: the answers there were stand, so nothing was judged again. */
const isGrownTo = (later: readonly Sides[], before: readonly Sides[] = []) =>
	later.length > before.length && isHeldBy(later, before);

/** The comparisons but those a later one took on, with more cases or replays: that one says all they said. */
export const notOutgrown = (
	comparisons: readonly ComparisonRecord[],
): ComparisonRecord[] =>
	comparisons.filter(
		({ n, setup }) =>
			!comparisons.some(
				(later) =>
					later.n > n &&
					later.setup.a === setup.a &&
					later.setup.b === setup.b &&
					later.setup.set === setup.set &&
					later.setup.rubric === setup.rubric &&
					isGrownTo(later.setup.pairs, setup.pairs),
			),
	);

/** `n`: the comparison drawn, its own number never an earlier look of itself. */
export function verdictBarOf(
	records: ReadForBar,
	asked: BarAsked,
	n: number,
): Bar {
	const { experiment, set } = asked;
	const tried = experiment.versions.filter((each) => !each.original).length;
	const isTest = set === "test";
	const drawnNow = drawnPairs(asked.samples.a, asked.samples.b, false);
	const earlier = (
		isTest
			? looksBefore(records, asked).filter(
					({ setup }) =>
						setup.rubric !== experiment.rubric ||
						!isGrownTo(drawnNow, setup.pairs),
				)
			: judgingsBefore(records, asked)
	).filter((each) => each.n !== n);
	const first = isTest
		? CONFIDENCE
		: // questions changed are another try at reading better by chance
			tuningConfidence(
				experiment.isConfirmable ?? experiment.cases.test !== undefined,
				tried + experiment.rubric - 1,
			);
	const confidence = 1 - (1 - first) / 2 ** earlier.length;
	const lookedIn = [
		...new Set(earlier.map(({ setup }) => setup.experiment)),
	].filter((each) => each !== experiment.n);
	return {
		confidence,
		least: leastCasesAt(confidence),
		tried,
		rubric: experiment.rubric,
		...(isTest ? { look: earlier.length + 1 } : {}),
		...(isTest && lookedIn.length ? { lookedIn } : {}),
		...(!isTest && earlier.length ? { judging: earlier.length + 1 } : {}),
	};
}

/** How often a version no better reads "better" on a criterion by chance, over those tried (at most): `1 in 13`. */
export const byChanceOf = (confidence: number, tried: number): string =>
	`1 in ${Math.max(1, Math.round(2 / ((1 - confidence) * Math.max(1, tried))))}`;
