import { expect, test } from "bun:test";
import type { CriterionEvidence } from "@graph-bench/contracts";
import { evidenceWords, targetsFirst, trustOf } from "./criterion-evidence";

const of = (
	criterion: string,
	ci95: [number, number],
	more: Partial<CriterionEvidence> = {},
): CriterionEvidence => ({
	criterion,
	grader: "pairwise",
	wins: 0,
	ties: 0,
	losses: 0,
	cases: 10,
	winRate: (ci95[0] + ci95[1]) / 2,
	ci95,
	trust: "not calibrated",
	...more,
});

const evidence = [
	of("plain", [0.2, 0.4]),
	of("clear", [0.55, 0.79]),
	of("short", [0.4, 0.6], { guardrail: "breached", trust: "trusted" }),
];

test("the targets lead, the rest keep the API's order", () => {
	expect(
		targetsFirst(evidence, ["short"]).map((each) => each.criterion),
	).toEqual(["short", "plain", "clear"]);
});

test("in words: per criterion, no pick across criteria", () => {
	const words = evidenceWords(evidence, ["clear"]);
	expect(words).toBe("better on clear · worse on plain · guardrail breached");
	expect(words).not.toMatch(/winner|improved|inconclusive|overall/);
	expect(evidenceWords([of("plain", [0.4, 0.6])])).toBe("same on all");
});

test("trust by criterion", () => {
	expect(trustOf(evidence).short).toBe("trusted");
});
