// How sure a comparison must be before it says better or worse, fixed at its draw (an earlier verdict is never read again):
// 95 %; stricter where a "better" would come by chance more often: at each later look at the test cases, at each judging
// again of the same samples, and over the versions tried when no test cases will check the keep. The fewest cases follow.
import {
	CONFIDENCE,
	leastCasesAt,
	tuningConfidence,
} from "@graph-bench/contracts";
import type { ComparisonSetup, Records } from "../records";
import type { Asked, JudgedExperiment } from "./compare-verb";

type BarAsked = Pick<
	Asked,
	"experiment" | "set" | "a" | "b" | "criteria" | "samples"
>;

type Bar = Pick<
	ComparisonSetup,
	"confidence" | "least" | "tried" | "look" | "judging" | "rubric"
>;

/** The number of the rubric in force, and of the one that judges a comparison. */
export const rubricInForce = ({ rubrics }: Pick<JudgedExperiment, "rubrics">) =>
	rubrics?.length || 1;
export const rubricOf = ({ rubric = 1 }: Pick<ComparisonSetup, "rubric">) =>
	rubric;

/** How many comparisons had judges read one of these samples before, of the same versions, by a criterion of this one, under this rubric. */
function judgingsBefore(
	records: Pick<Records, "comparisons">,
	{ experiment, a, b, criteria, samples }: BarAsked,
	n: number,
): number {
	if (a === b) return 0;
	const read = new Set(samples.b.map(({ id }) => id));
	const byJudges = criteria
		.filter((each) => each.grader !== "programmatic")
		.map((each) => each.name);
	return records.comparisons
		.of(experiment.n)
		.filter(
			({ n: other, setup }) =>
				other !== n &&
				!setup.set &&
				setup.a === a &&
				setup.b === b &&
				rubricOf(setup) === rubricInForce(experiment) &&
				setup.criteria.some((each) => byJudges.includes(each.name)) &&
				setup.pairs.some((pair) => read.has(pair.b)) &&
				records.comparisons
					.judgements(other)
					.some(({ from }) => from !== "checks" && from !== "settled"),
		).length;
}

/** `n`: the comparison drawn, its own number never an earlier look of itself. */
export function verdictBarOf(
	records: Pick<Records, "comparisons">,
	asked: BarAsked,
	n: number,
): Bar {
	const { experiment, set } = asked;
	const rubric = rubricInForce(experiment);
	const tried = (experiment.versions ?? []).filter(
		(each) => !each.original,
	).length;
	const earlier =
		set === "test"
			? records.comparisons
					.of(experiment.n)
					.filter((each) => each.setup.set === "test" && each.n !== n).length
			: set === "tuning"
				? judgingsBefore(records, asked, n)
				: 0;
	const first =
		set === "test"
			? CONFIDENCE
			: tuningConfidence(experiment.cases?.test !== undefined, tried);
	const confidence = 1 - (1 - first) / 2 ** earlier;
	return {
		confidence,
		least: leastCasesAt(confidence),
		tried,
		rubric,
		...(set === "test" ? { look: earlier + 1 } : {}),
		...(set === "tuning" && earlier ? { judging: earlier + 1 } : {}),
	};
}

/** How often a version no better reads "better" on a criterion by chance, over those tried (at most): `1 in 13`. */
export const byChanceOf = (confidence: number, tried = 1): string =>
	`1 in ${Math.max(1, Math.round(2 / ((1 - confidence) * Math.max(1, tried))))}`;
