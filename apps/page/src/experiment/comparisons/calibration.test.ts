// The calibration page's words (criterion-verdicts#D4, prototype 1324): each grader named as the bench says, the rubric's
// graders counted, κ read only where the grader picked a side.
import { expect, test } from "bun:test";
import type { CriterionAgreement } from "@graph-bench/contracts";
import { gradersCountOf, graderWordsOf, hasGraderPick } from "./calibration";

test("each criterion's grader is named from the API, single or pairwise (v1-F2)", () => {
	expect(graderWordsOf("single")).toBe("LLM grader · single");
	expect(graderWordsOf("pairwise")).toBe("LLM grader · pairwise");
});

test("the rubric counts its LLM-graded criteria and its programmatic checks (v1-F15)", () => {
	const criterion = { name: "x", asks: "?", grader: "pairwise" } as const;
	expect(
		gradersCountOf({
			criteria: [criterion, criterion],
			checks: [{ name: "fits" }, { name: "short" }, { name: "first" }],
		}),
	).toBe("2 LLM-graded · 3 programmatic");
	expect(gradersCountOf({ criteria: [criterion], checks: [] })).toBe(
		"1 LLM-graded",
	);
});

test("κ is read only where the grader picked a side at least once (v2-F9)", () => {
	const ties = {
		A: { A: 0, tie: 3, B: 0 },
		tie: { A: 0, tie: 3, B: 0 },
		B: { A: 0, tie: 3, B: 0 },
	};
	expect(hasGraderPick({ confusion: ties } as CriterionAgreement)).toBe(false);
	expect(
		hasGraderPick({
			confusion: { ...ties, B: { A: 0, tie: 2, B: 1 } },
		} as CriterionAgreement),
	).toBe(true);
});
