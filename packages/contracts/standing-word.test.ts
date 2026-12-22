// The word a verdict is said in, the same wherever it is read.
import { expect, test } from "bun:test";
import { standingWordOf, tooFewReasonOf } from ".";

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

test("V5-4: why too few cases can't tell, in the one sentence show and the page say it", () => {
	const few = { n: 6, moved: { up: 0, down: 0 }, needed: 7 };
	expect(
		tooFewReasonOf(
			{ ...few, winRate: { value: 0.5, low: 0, high: 1 } },
			"cases",
		),
	).toBe("0 of 6 cases up, 0 down; a result needs 7");
	expect(tooFewReasonOf(few, "conversations")).toBe(
		"6 conversations; a result needs 7",
	);
	expect(tooFewReasonOf({ ...few, n: 0 }, "cases")).toBe(
		"nothing to read on any case",
	);
});

test("W-8, W-9: a result inside the original's own spread, plainly, as show and the page both say it", async () => {
	const { insideSpreadWordsOf } = await import(".");
	const verdict = {
		grader: "pairwise" as const,
		winRate: { value: 0.58, low: 0.45, high: 0.75 },
		spread: { low: 0.51, high: 0.875 },
	};
	expect(insideSpreadWordsOf(verdict)).toBe(
		"+16 is inside the +2 to +75 the original scores against itself",
	);
	expect(
		insideSpreadWordsOf({ ...verdict, spread: { low: 0.4, high: 0.65 } }),
	).toBe("+16 is inside the −20 to +30 the original scores against itself");
	const { spread: _, ...unread } = verdict;
	expect(insideSpreadWordsOf(unread)).toBeUndefined();
});
