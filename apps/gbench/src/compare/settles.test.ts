// T14: what so many groups can detect, said before anything is spent.
import { expect, test } from "bun:test";
import { leastCasesAt, tuningConfidence } from "@graph-bench/contracts";
import { smallestChangeOf, smallestChangeText } from "./settles";

test("the smallest change N groups can read: none below the fewest, smaller with more, said in the score unit", () => {
	const least = leastCasesAt(tuningConfidence(true, 1));
	expect(smallestChangeOf(least - 1, 3, "pairwise")).toBeUndefined();
	const at = (n: number) => smallestChangeOf(n, 3, "programmatic") ?? 0;
	expect(at(6)).toBeGreaterThan(at(12));
	expect(at(12)).toBeGreaterThan(at(24));
	// a 1–5 grade moves four points: its floor is a quarter as far in the unit
	expect(smallestChangeOf(12, 3, "single")).toBe(
		Math.ceil((smallestChangeOf(12, 3, "programmatic") ?? 0) / 4),
	);
	expect(smallestChangeText(6, 3, ["pairwise", "programmatic"])).toBe(
		`with 6 conversations, only a change of ±${smallestChangeOf(6, 3, "pairwise")} or more can read better or worse`,
	);
	expect(smallestChangeText(12, 6, ["pairwise", "single"])).toMatch(
		/^with 12 conversations, only a change of ±\d+ or more can read better or worse \(±\d+ on a 1–5 grade\)$/,
	);
	expect(smallestChangeText(2, 0, ["pairwise"])).toBeUndefined();
});
