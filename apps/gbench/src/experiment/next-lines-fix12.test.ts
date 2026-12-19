// NEW-22: no next line offers a missing version; NEW-23: a refused round offers itself again; SK-1: the self-check first.
import { expect, test } from "bun:test";
import type { ExperimentState } from "@graph-bench/contracts";
import { compareLinesAfterRound, roundAgainLine } from "./experiment-rounds";
import { liveVersionsOf, nextLinesOf } from "./experiment-show";

const running = {
	address: "exp:1",
	phase: "running",
	steps: [],
	cases: { tuning: { tag: "t" } },
	samples: { own: 0, reused: 0 },
	toJudgeAgain: [],
	versions: [
		{ name: "original", commit: "a", original: true },
		{ name: "v2", commit: "b", original: false, missing: true },
		{ name: "v3", commit: "c", original: false },
	],
} as unknown as ExperimentState;

test("a missing version is left out of the round's line", () => {
	expect(liveVersionsOf(running)).toEqual(["original", "v3"]);
	expect(nextLinesOf(running)).toEqual([
		"gbench resend --tag t --versions original,v3 --n 3 --dry",
	]);
});

test("NEW-23: a round's check refusal offers the round again, its flags kept, never replay", () => {
	const again = roundAgainLine({
		verb: "resend",
		args: [],
		flags: { tag: "t", versions: "original,v2", n: "3", through: "nosuch" },
		folder: "",
	});
	expect(again({ through: null })).toBe(
		"gbench resend --tag t --versions 'original,v2' --n 3",
	);
	expect(again({ through: "check", forS: 240 })).toBe(
		"gbench resend --tag t --versions 'original,v2' --n 3 --through check --for 240",
	);
});

test("SK-1: a round's next is the judges' self-check first while there is none, then the comparison", () => {
	const withComparisons = (selfCheck: boolean) => ({
		comparisons: {
			of: () => [{ setup: { selfCheck } }],
		},
	});
	expect(
		compareLinesAfterRound(withComparisons(false) as never, running, [
			"original",
			"v2",
		]),
	).toEqual(["gbench compare original original", "gbench compare original v2"]);
	expect(
		compareLinesAfterRound(withComparisons(true) as never, running, [
			"original",
			"v2",
		]),
	).toEqual(["gbench compare original v2"]);
	// a round of the versions that joined alone is compared with the original still; the original's alone asks for one
	expect(
		compareLinesAfterRound(withComparisons(true) as never, running, [
			"v2",
			"v3",
		]),
	).toEqual(["gbench compare original v2", "gbench compare original v3"]);
	expect(
		compareLinesAfterRound(withComparisons(true) as never, running, [
			"original",
		])[0],
	).toStartWith("gbench version add v2 ");
});
