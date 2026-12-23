// The cases' marks said in their own tips, in the words the legend lines had (T50), now nowhere else.
import { expect, test } from "bun:test";
import { DISAGREED_TIP, deltaTipOf, UNSTABLE_TIP } from "./mark-tips";

test("Δ, ± and the dashed outline each say what they mean, in the legend's words", () => {
	expect(deltaTipOf("original", "v5", "holds-more-value")).toBe(
		"Δ how much better v5 is than original on holds-more-value, in that case: −1 to +1, above 0 better",
	);
	expect(UNSTABLE_TIP).toBe(
		"± unstable: its replays answered very differently, so one alone is not reliable",
	);
	expect(DISAGREED_TIP).toBe(
		"judgments disagreed: the two judgments of a pair picked differently, so it is not reliable",
	);
});
