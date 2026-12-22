// The word a verdict is said in, the same wherever it is read.
import { expect, test } from "bun:test";
import { standingWordOf } from ".";

const NONE = "no clear difference";

test("a question that must not worsen reads no loss seen only with no case down; a loss not clear can't tell", () => {
	const word = (
		guardrail?: Parameters<typeof standingWordOf>[0]["guardrail"],
	) => standingWordOf({ standing: NONE, ...(guardrail ? { guardrail } : {}) });
	expect(word("no drop seen")).toBe("no loss seen");
	expect(word("drop not clear")).toBe("can't tell");
	expect(word("cannot break")).toBe("can't tell");
	expect(word("breached")).toBe("worse");
	expect(word()).toBe("can't tell");
	expect(
		standingWordOf({ standing: "better", guardrail: "no drop seen" }),
	).toBe("better");
	expect(
		standingWordOf({ standing: "too few cases", guardrail: "no drop seen" }),
	).toBe("can't tell");
	expect(standingWordOf({ standing: "tied" })).toBe("same");
});

test("T51: same only on an interval within the band of no change; inside the A/A spread otherwise can't tell", () => {
	const of = (low: number, high: number, withinSpread?: true) =>
		standingWordOf({
			standing: NONE,
			grader: "pairwise",
			winRate: { value: (low + high) / 2, low, high },
			...(withinSpread ? { withinSpread } : {}),
		});
	expect(of(0.47, 0.53)).toBe("same");
	expect(of(0.3, 0.7)).toBe("can't tell");
	// score +52, interval +2 to +100, inside the original's −50 to +100
	expect(of(0.51, 1, true)).toBe("can't tell");
	expect(
		standingWordOf({
			standing: "better",
			grader: "pairwise",
			withinSpread: true,
		}),
	).toBe("can't tell");
});
