// NEW-22: a next line never offers a version whose worktree is gone.
import { expect, test } from "bun:test";
import type { ExperimentState } from "@graph-bench/contracts";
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
