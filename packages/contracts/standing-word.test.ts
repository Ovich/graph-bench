// The word a verdict is said in, the same wherever it is read.
import { expect, test } from "bun:test";
import { replaysWentWords, scoreWordOf, standingWordOf } from ".";

const NONE = "no clear difference";

test("a criterion that must not get worse reads by the rule of any other: its interval's, whatever its cases did", () => {
	const word = (standing: Parameters<typeof standingWordOf>[0]["standing"]) =>
		standingWordOf({
			standing,
			guardrail: true,
			went: { better: 2, same: 1, worse: 3 },
		});
	expect(word("worse")).toBe("worse");
	expect(word("better")).toBe("better");
	expect(word(NONE)).toBe("can't tell");
	expect(word("nothing to read")).toBe("can't tell");
	expect(word("tied")).toBe("same");
});

test("equal on every replay is same, however wide its interval, whether it must not get worse or is to improve", () => {
	const wide = { value: 0.5, low: 0.1, high: 0.9 };
	const word = (better: number, worse: number, guardrail?: true) =>
		standingWordOf({
			standing: NONE,
			grader: "pairwise",
			winRate: wide,
			went: { better, same: 5, worse },
			...(guardrail ? { guardrail } : {}),
		});
	expect([word(0, 0), word(0, 0, true)]).toEqual(["same", "same"]);
	expect([word(1, 1), word(0, 1, true)]).toEqual(["can't tell", "can't tell"]);
	expect(standingWordOf({ standing: NONE })).toBe("can't tell");
	expect(
		standingWordOf({
			standing: "not judged yet",
			went: { better: 0, same: 2, worse: 0 },
		}),
	).toBe("can't tell");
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

test("how a question's replays went: the sum is every replay judged", () => {
	expect(replaysWentWords({ went: { better: 8, same: 1, worse: 1 } })).toBe(
		"worse 1 · same 1 · better 8 · 10 replays",
	);
	expect(replaysWentWords({ went: { better: 1, same: 0, worse: 0 } })).toBe(
		"worse 0 · same 0 · better 1 · 1 replay",
	);
	// not all of those asked of it answered yet, or ever
	expect(
		replaysWentWords({
			went: { better: 2, same: 0, worse: 0 },
			replaysAsked: 6,
		}),
	).toBe("worse 0 · same 0 · better 2 · 2 of 6 replays");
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
