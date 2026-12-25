import { expect, test } from "bun:test";
import type { RubricCriterion } from "@graph-bench/contracts";
import { isWithoutGrades } from "./grade-hint";

const asked = (grader: RubricCriterion["grader"]): RubricCriterion => ({
	name: grader,
	asks: "?",
	grader,
	nodes: ["write"],
});

test("grades are told of where criteria are asked and none is graded, while the experiment runs", () => {
	const of = (
		graders: RubricCriterion["grader"][],
		phase: "running" | "ended" = "running",
	) => isWithoutGrades({ phase, questions: graders.map(asked) });
	expect(of(["pairwise", "yes or no", "programmatic"])).toBe(true);
	expect(of(["pairwise", "single"])).toBe(false);
	expect(of([])).toBe(false);
	expect(of(["pairwise"], "ended")).toBe(false);
});
