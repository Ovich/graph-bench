// NEW-22: a next line never offers a version whose worktree is gone; NEW-23: a round refused offers the round again.
import { expect, test } from "bun:test";
import type { ExperimentState } from "@graph-bench/contracts";
import { roundAgainLine } from "./experiment-rounds";
import { liveVersionsOf, nextLinesOf } from "./experiment-show";

const running = {
	address: "exp:1",
	phase: "running",
	steps: [],
	cases: { tuning: { tag: "t" } },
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
