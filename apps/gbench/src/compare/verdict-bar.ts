// How sure a comparison must be before it says better or worse, fixed at its draw (an earlier verdict is never read again):
// 95 %; stricter where a "better" would come by chance more often: at each later look at the test cases, and over the
// versions tried when no test cases will check the keep.
import type { ComparisonSetup, Records } from "../records";
import type { JudgedExperiment } from "./compare-verb";
import { CONFIDENCE } from "./intervals";

type Bar = Pick<ComparisonSetup, "confidence" | "tried" | "look" | "rubric">;

/** The number of the rubric in force, and of the one that judges a comparison. */
export const rubricInForce = ({ rubrics }: Pick<JudgedExperiment, "rubrics">) =>
	rubrics?.length || 1;
export const rubricOf = ({ rubric = 1 }: Pick<ComparisonSetup, "rubric">) =>
	rubric;

/** `n`: the comparison drawn, its own number never an earlier look of itself. */
export function verdictBarOf(
	records: Pick<Records, "comparisons">,
	experiment: JudgedExperiment,
	set: "tuning" | "test" | "fresh",
	n: number,
): Bar {
	const doubt = 1 - CONFIDENCE;
	const rubric = rubricInForce(experiment);
	const tried = (experiment.versions ?? []).filter(
		(each) => !each.original,
	).length;
	if (set === "test") {
		const look =
			1 +
			records.comparisons
				.of(experiment.n)
				.filter((each) => each.setup.set === "test" && each.n !== n).length;
		return { confidence: 1 - doubt / 2 ** (look - 1), tried, look, rubric };
	}
	const isChecked = experiment.cases?.test !== undefined;
	return {
		confidence: isChecked ? CONFIDENCE : 1 - doubt / Math.max(1, tried),
		tried,
		rubric,
	};
}

/** How often a version no better reads "better" on a criterion by chance, over those tried (at most): `1 in 13`. */
export const byChanceOf = (confidence: number, tried = 1): string =>
	`1 in ${Math.max(1, Math.round(2 / ((1 - confidence) * Math.max(1, tried))))}`;
