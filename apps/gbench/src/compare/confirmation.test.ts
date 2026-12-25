// What confirms a version answers in one of three words, by the criteria it was better on alone; one that must not get worse
// is named beside it.
import { expect, test } from "bun:test";
import type { CriterionVerdict } from "@graph-bench/contracts";
import { confirmationOf } from "./confirmation";

const verdict = (
	reading: string,
	standing: CriterionVerdict["standing"],
	/** One that must not get worse. */
	guardrail?: true,
): CriterionVerdict => ({
	reading,
	grader: "pairwise",
	nodes: ["soft_skills"],
	answered: { count: 6, of: 6 },
	n: 6,
	cases: 6,
	moved: { up: 2, down: 3 },
	standing,
	...(guardrail ? { guardrail } : {}),
	deltas: [],
});

/** The main one as tried, and one that must not get worse. */
const TRIED = [
	verdict("proofs-easy-to-find", "better"),
	verdict("levels-fit-their-proofs", "no clear difference", true),
];
const open = {
	went: { better: 5, same: 6, worse: 7 },
	winRate: { value: 0.45, low: 0.3, high: 0.6 },
};

test("the main criterion better on the new cases: confirmed", () => {
	expect(
		confirmationOf(TRIED, [
			verdict("proofs-easy-to-find", "better"),
			verdict("levels-fit-their-proofs", "better", true),
		]),
	).toEqual({
		kind: "confirmed",
		why: "better again: proofs-easy-to-find · held: levels-fit-their-proofs",
	});
});

test("the main criterion worse there: not confirmed", () => {
	expect(
		confirmationOf(TRIED, [
			verdict("proofs-easy-to-find", "worse"),
			verdict("levels-fit-their-proofs", "better", true),
		]),
	).toEqual({ kind: "not confirmed", why: "worse: proofs-easy-to-find" });
});

test("the main criterion can't tell there, or is the same, or had nothing to read: can't tell, with its numbers and interval", () => {
	const found = (main: CriterionVerdict) =>
		confirmationOf(TRIED, [
			main,
			verdict("levels-fit-their-proofs", "better", true),
		]);
	const main = verdict("proofs-easy-to-find", "no clear difference");
	expect(found({ ...main, ...open })).toEqual({
		kind: "can't tell",
		why: "proofs-easy-to-find: worse 7 · same 6 · better 5 · 18 replays · score −10, interval −40 to +20",
	});
	expect(
		found({ ...main, ...open, went: { better: 0, same: 18, worse: 0 } }),
	).toEqual({
		kind: "can't tell",
		why: "same: proofs-easy-to-find: worse 0 · same 18 · better 0 · 18 replays · score −10, interval −40 to +20",
	});
	expect(found(verdict("proofs-easy-to-find", "nothing to read"))).toEqual({
		kind: "can't tell",
		why: "nothing to read: proofs-easy-to-find",
	});
});

test("one that must not get worse and did, or had nothing to read, is named beside confirmed", () => {
	const beside = (guard: CriterionVerdict) =>
		confirmationOf(TRIED, [verdict("proofs-easy-to-find", "better"), guard]);
	expect(beside(verdict("levels-fit-their-proofs", "worse", true))).toEqual({
		kind: "confirmed",
		why: "better again: proofs-easy-to-find · worse: levels-fit-their-proofs",
	});
	expect(
		beside({
			...verdict("levels-fit-their-proofs", "nothing to read", true),
			n: 0,
		}),
	).toEqual({
		kind: "confirmed",
		why: "better again: proofs-easy-to-find · nothing to read: levels-fit-their-proofs",
	});
});

test("one that must not get worse and did turns no can't tell into another word: it is named beside it", () => {
	expect(
		confirmationOf(TRIED, [
			{ ...verdict("proofs-easy-to-find", "no clear difference"), ...open },
			verdict("levels-fit-their-proofs", "worse", true),
		]),
	).toEqual({
		kind: "can't tell",
		why: "proofs-easy-to-find: worse 7 · same 6 · better 5 · 18 replays · score −10, interval −40 to +20 · worse: levels-fit-their-proofs",
	});
});

test("several main ones: one worse is not confirmed, else one better is confirmed", () => {
	const tried = [verdict("clear", "better"), verdict("kind", "better")];
	const kindOf = (...standings: CriterionVerdict["standing"][]) =>
		confirmationOf(
			tried,
			standings.map((each, at) => verdict(["clear", "kind"][at] ?? "", each)),
		).kind;
	expect(kindOf("better", "worse")).toBe("not confirmed");
	expect(kindOf("better", "no clear difference")).toBe("confirmed");
	expect(kindOf("no clear difference", "nothing to read")).toBe("can't tell");
});

test("only criteria that must not get worse: one worse is not confirmed, all better or same confirmed, else can't tell", () => {
	const kindOf = (...standings: CriterionVerdict["standing"][]) =>
		confirmationOf(
			[],
			standings.map((each, at) => verdict(`g${at}`, each, true)),
		).kind;
	expect(kindOf("better", "worse")).toBe("not confirmed");
	expect(kindOf("better", "tied")).toBe("confirmed");
	expect(kindOf("better", "no clear difference")).toBe("can't tell");
	expect(kindOf("better", "nothing to read")).toBe("can't tell");
});

test("C3-6: guards the rows read as can't tell are never said held: each named by its row's own word", () => {
	const tried = [
		verdict("answers-the-question", "better"),
		verdict("nothing-beyond-the-words", "no clear difference", true),
		verdict("filed-where-it-belongs", "no clear difference", true),
		verdict("nothing-lost", "no clear difference", true),
	];
	const found = [
		verdict("answers-the-question", "better"),
		verdict("nothing-beyond-the-words", "better", true),
		{
			...verdict("filed-where-it-belongs", "no clear difference", true),
			moved: { up: 1, down: 4 },
		},
		{
			...verdict("nothing-lost", "no clear difference", true),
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
