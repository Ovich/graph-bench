// How sure a comparison must be before it says better or worse, fixed at its draw (an earlier verdict is never read again):
// 95 %; stricter where a "better" would come by chance more often: at each later look at the test cases, at each judging
// again of the same samples, and over the versions tried when no test cases will check the keep. The fewest cases follow.
import {
	CONFIDENCE,
	leastCasesAt,
	tuningConfidence,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import type { ComparisonSetup, Records } from "../records";
import type { Asked, JudgedExperiment } from "./compare-verb";
import { isByJudge } from "./judge-files";

type BarAsked = Pick<
	Asked,
	"experiment" | "set" | "a" | "b" | "criteria" | "samples"
> & {
	/** The cases read, by name. */
	cases: readonly string[];
};

type Bar = Pick<
	ComparisonSetup,
	"confidence" | "least" | "tried" | "look" | "lookedIn" | "judging" | "rubric"
>;

type ReadForBar = Pick<Records, "comparisons" | "cases">;

/** The number of the rubric in force, and of the one that judges a comparison. */
export const rubricInForce = ({ rubrics }: Pick<JudgedExperiment, "rubrics">) =>
	rubrics?.length || 1;
export const rubricOf = ({ rubric = 1 }: Pick<ComparisonSetup, "rubric">) =>
	rubric;

/** The looks any experiment took at one of these recorded inputs held back as test cases. */
function looksBefore(records: ReadForBar, { cases }: BarAsked) {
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
 * the version; else those whose judges read one of these samples, by a criterion of this one, under this rubric.
 */
function judgingsBefore(
	records: ReadForBar,
	{ experiment, set, a, b, criteria, samples }: BarAsked,
) {
	if (a === b) return [];
	const read = new Set(samples.b.map(({ id }) => id));
	const byJudges = criteria
		.filter((each) => each.grader !== "programmatic")
		.map((each) => each.name);
	const of = records.comparisons
		.of(experiment.n)
		.filter(({ setup }) => setup.a === a && setup.b === b);
	if (set === "fresh") return of.filter(({ setup }) => setup.set === "fresh");
	return of.filter(
		({ n, setup }) =>
			!setup.set &&
			rubricOf(setup) === rubricInForce(experiment) &&
			setup.criteria.some((each) => byJudges.includes(each.name)) &&
			setup.pairs.some((pair) => read.has(pair.b)) &&
			records.comparisons.judgements(n).some(isByJudge),
	);
}

/** `n`: the comparison drawn, its own number never an earlier look of itself. */
export function verdictBarOf(
	records: ReadForBar,
	asked: BarAsked,
	n: number,
): Bar {
	const { experiment, set } = asked;
	const tried = (experiment.versions ?? []).filter(
		(each) => !each.original,
	).length;
	const isTest = set === "test";
	const earlier = (
		isTest ? looksBefore(records, asked) : judgingsBefore(records, asked)
	).filter((each) => each.n !== n);
	const first = isTest
		? CONFIDENCE
		: tuningConfidence(experiment.cases?.test !== undefined, tried);
	const confidence = 1 - (1 - first) / 2 ** earlier.length;
	const lookedIn = [
		...new Set(earlier.map(({ setup }) => setup.experiment)),
	].filter((each) => each !== experiment.n);
	return {
		confidence,
		least: leastCasesAt(confidence),
		tried,
		rubric: rubricInForce(experiment),
		...(isTest ? { look: earlier.length + 1 } : {}),
		...(isTest && lookedIn.length ? { lookedIn } : {}),
		...(!isTest && earlier.length ? { judging: earlier.length + 1 } : {}),
	};
}

/** How often a version no better reads "better" on a criterion by chance, over those tried (at most): `1 in 13`. */
export const byChanceOf = (confidence: number, tried = 1): string =>
	`1 in ${Math.max(1, Math.round(2 / ((1 - confidence) * Math.max(1, tried))))}`;
