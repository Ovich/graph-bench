// The calibration page's words (criterion-verdicts#D4, prototype 1324): each grader named as the bench says, the rubric's
// graders counted.
import { expect, test } from "bun:test";
import { gradersCountOf, graderWordsOf } from "./calibration";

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
