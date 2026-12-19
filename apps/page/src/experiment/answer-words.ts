// One answer as the page writes it: a judge's yes or no, a check's pass, fail or share, a grade.
import { type CriterionGrader, valueReachOf } from "@graph-bench/contracts";

export function answerWords(value: number, grader: CriterionGrader): string {
	if (grader === "yes or no" && (value === 0 || value === 1))
		return value ? "yes" : "no";
	if (grader === "programmatic" && (value === 0 || value === 1))
		return value ? "✓" : "✕";
	if (valueReachOf(grader) === 1) return `${Math.round(value * 100)} %`;
	return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** Decimals a difference is written with: a share moves by 1 at most, a grade by 4. */
export const digitsOf = (grader: CriterionGrader): number =>
	valueReachOf(grader) === 1 ? 2 : 1;
