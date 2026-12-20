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
	// what older rules settled is settled by none of today's
	for (const settled of [
		{ standing: "better" },
		{ standing: "worse" },
		{ standing: NONE, guardrail: "breached" },
	] as const)
		expect(standingWordOf({ ...settled, olderRules: true })).toBe("can't tell");
});
