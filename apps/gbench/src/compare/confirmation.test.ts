// T72: finish's "confirmed" rests on the questions a version was to win, never on one that must not worsen: that one held,
// or got worse.
import { expect, test } from "bun:test";
import type { CriterionVerdict } from "@graph-bench/contracts";
import { confirmationOf } from "./confirmation";

const verdict = (
	reading: string,
	standing: CriterionVerdict["standing"],
	guardrail?: CriterionVerdict["guardrail"],
): CriterionVerdict => ({
	reading,
	grader: "pairwise",
	nodes: ["soft_skills"],
	answered: { count: 6, of: 6 },
	n: 6,
	cases: 6,
	needed: 6,
	moved: { up: 2, down: 3 },
	standing,
	...(guardrail ? { guardrail } : {}),
	deltas: [],
});

test("the round-from-zero shape: the aim can't tell, a guard up: not confirmed, the guard never rests it", () => {
	const tried = [
		verdict("proofs-easy-to-find", "no clear difference"),
		verdict("levels-fit-their-proofs", "better", "no drop seen"),
	];
	const heldBack = [
		verdict("proofs-easy-to-find", "no clear difference"),
		verdict("levels-fit-their-proofs", "better", "no drop seen"),
	];
	expect(confirmationOf(tried, heldBack)).toEqual({
		isConfirmed: false,
		why: "no clear difference: proofs-easy-to-find",
	});
});

test("an aim better again is confirmed, its guards said held; a guard that got worse confirms nothing", () => {
	const tried = [
		verdict("proofs-easy-to-find", "better"),
		verdict("levels-fit-their-proofs", "no clear difference", "no drop seen"),
	];
	expect(
		confirmationOf(tried, [
			verdict("proofs-easy-to-find", "better"),
			verdict("levels-fit-their-proofs", "better", "no drop seen"),
		]),
	).toEqual({
		isConfirmed: true,
		why: "better again: proofs-easy-to-find · held: levels-fit-their-proofs",
	});
	expect(
		confirmationOf(tried, [
			verdict("proofs-easy-to-find", "better"),
			verdict("levels-fit-their-proofs", "no clear difference", "breached"),
		]),
	).toEqual({
		isConfirmed: false,
		why: "got worse: levels-fit-their-proofs",
	});
});
