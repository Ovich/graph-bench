// The word a verdict is said in, the same wherever it is read.
import { expect, test } from "bun:test";
import { fewWordsOf, scoreWordOf, standingWordOf } from ".";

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

test("T51: same only on an interval within the band of no change", () => {
	const of = (low: number, high: number) =>
		standingWordOf({
			standing: NONE,
			grader: "pairwise",
			winRate: { value: (low + high) / 2, low, high },
		});
	expect(of(0.47, 0.53)).toBe("same");
	expect(of(0.3, 0.7)).toBe("can't tell");
});

test("under six conversations: how its replays went, or why nothing was read, in the one sentence show and the page say", () => {
	const went = (better: number, same: number, worse: number) =>
		fewWordsOf({ went: { better, same, worse } });
	expect(went(8, 1, 1)).toBe("worse 1 · same 1 · better 8 · 10 replays");
	expect(went(1, 0, 0)).toBe("worse 0 · same 0 · better 1 · 1 replay");
	expect(went(0, 3, 0)).toBe("worse 0 · same 3 · better 0 · 3 replays");
	expect(fewWordsOf({})).toBe("nothing to read on any case");
	expect(fewWordsOf({ noVerdict: "the reader x finds nothing" })).toBe(
		"the reader x finds nothing",
	);
});

test("a score, a delta or a bound is rounded where it is said: float noise and −0 read 0, a small change stays", () => {
	const said = (value: number) =>
		scoreWordOf({ grader: "programmatic" }, value);
	expect(said(-2e-16)).toBe("0");
	expect(said(2e-16)).toBe("0");
	expect(said(-0)).toBe("0");
	expect(said(-0.0004)).toBe("0");
	expect(said(0.004)).toBe("+0.4");
	expect(said(-0.004)).toBe("−0.4");
	expect(said(-0.42)).toBe("−42");
});
