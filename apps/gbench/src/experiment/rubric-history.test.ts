// What a set of questions changes against the one before: a question's words, or only the program its reader or its check
// runs, each told as what it is.
import { expect, test } from "bun:test";
import type { Rubric, RubricCriterion } from "@graph-bench/contracts";
import { changesTextOf } from "@graph-bench/contracts";
import type { ExperimentSetup } from "../records";
import { rubricsOf } from "./rubric-history";

const asked = (
	name: string,
	more: Partial<RubricCriterion> = {},
): RubricCriterion => ({
	name,
	asks: `Which is ${name}?`,
	grader: "pairwise",
	nodes: ["write"],
	...more,
});

test("a reader's or a check's program changed alone is said so, never reworded", () => {
	const set = (criteria: RubricCriterion[]): Rubric => ({ criteria, at: "" });
	const before = set([
		asked("kind", { reader: "./section.mjs", program: "a1" }),
		asked("warm"),
		asked("short", {
			grader: "programmatic",
			check: "./short.mjs",
			program: "c1",
		}),
		asked("gone"),
	]);
	const now = set([
		asked("kind", { reader: "./section.mjs", program: "a2" }),
		asked("warm", { asks: "Which is warmer?" }),
		asked("short", {
			grader: "programmatic",
			check: "./short.mjs",
			program: "c2",
		}),
		asked("first kind", { reader: "./section.mjs", program: "a2" }),
	]);
	const [, last] = rubricsOf({
		rubric: now,
		rubrics: [before, now],
	} as ExperimentSetup);
	expect(changesTextOf(last?.changes ?? [])).toBe(
		"reader changed kind, reworded warm, check changed short, + first kind, − gone",
	);
});
