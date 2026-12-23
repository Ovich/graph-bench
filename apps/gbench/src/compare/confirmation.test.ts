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

test("C3-6: guards the rows read as can't tell are never said held: each named by its row's own word", () => {
	const tried = [
		verdict("answers-the-question", "better"),
		verdict("nothing-beyond-the-words", "no clear difference", "no drop seen"),
		verdict("filed-where-it-belongs", "no clear difference", "no drop seen"),
		verdict("nothing-lost", "no clear difference", "no drop seen"),
	];
	const found = [
		verdict("answers-the-question", "better"),
		verdict("nothing-beyond-the-words", "better", "no drop seen"),
		{
			...verdict(
				"filed-where-it-belongs",
				"no clear difference",
				"drop not clear",
			),
			moved: { up: 1, down: 4 },
		},
		{
			...verdict("nothing-lost", "no clear difference", "drop not clear"),
			moved: { up: 2, down: 3 },
		},
	];
	expect(confirmationOf(tried, found).why).toBe(
		"better again: answers-the-question · held: nothing-beyond-the-words · can't tell: filed-where-it-belongs, nothing-lost",
	);
	expect(
		confirmationOf(tried, [found[0] as CriterionVerdict, ...found.slice(2)])
			.why,
	).toBe(
		"better again: answers-the-question · can't tell: filed-where-it-belongs, nothing-lost",
	);
});
