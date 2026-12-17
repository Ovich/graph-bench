import { expect, test } from "bun:test";
import type { CriterionEvidence } from "@graph-bench/contracts";
import {
	betterSideWords,
	evidenceWords,
	targetsFirst,
	trustOf,
} from "./criterion-evidence";
import { trustFiguresWords } from "../rubric-table";
import { whyNamed } from "./pair";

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

test("the better side is the subject, a guardrail never better on (v1-F18, F23)", () => {
	const names = { a: "v1", b: "original" };
	expect(betterSideWords(evidence, names)).toBe(
		"v1 better on clear · original better on plain · guardrail breached",
	);
	const held = [of("short", [0.9, 1], { guardrail: "held" })];
	expect(betterSideWords(held, names)).not.toMatch(/better on short/);
	expect(evidenceWords(held)).not.toMatch(/better on short/);
});

test("a judge's 1: is the side it was shown first, 2: the other (v1-F21, F24)", () => {
	const names = { a: "v2", b: "original" };
	const why = "1: drops offer title; 2: offer title";
	expect(whyNamed(why, names, "a")).toBe(
		"v2: drops offer title; original: offer title",
	);
	expect(whyNamed(why, names, "b")).toBe(
		"original: drops offer title; v2: offer title",
	);
	expect(whyNamed("tight", names, "b")).toBe("tight");
});

test("a trust's tooltip gives the served κ, its range, the pairs and the bar (v1-F28)", () => {
	expect(
		trustFiguresWords({ n: 30, kappa: 0.41, kappaCi: [0.18, 0.63] }),
	).toBe("κ 0.41 (0.18–0.63) on 30 pairs, bar 0.6");
	expect(
		trustFiguresWords({
			n: 12,
			kappa: 0,
			kappaCi: [0, 0],
			kappaNa: "the grader gave one label every time",
		}),
	).toBe("κ n/a: the grader gave one label every time; on 12 pairs");
});
