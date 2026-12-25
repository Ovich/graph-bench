import { expect, test } from "bun:test";
import {
	costWordsOf,
	runTimeWords,
	standingOf,
	tookWordsOf,
} from "./run-words";

test("waiting on a person is said as waiting, never in the error's tone", () => {
	expect(standingOf("interrupted").tone).toBe("wait");
	expect(standingOf("error")).toEqual({ words: "failed", tone: "err" });
	expect(standingOf("success")).toEqual({ words: "finished" });
});

test("a run's time in the units it is read in", () => {
	expect(tookWordsOf(3_940)).toBe("3.9 s");
	expect(tookWordsOf(59_990)).toBe("1 min 0 s");
	expect(tookWordsOf(72_000)).toBe("1 min 12 s");
	expect(tookWordsOf(7_500_000)).toBe("2 h 5 min");
});

test("so far while it goes; no time at all for an end not recorded", () => {
	const startedAt = "2026-12-24T12:00:00.000Z";
	const now = Date.parse(startedAt) + 12_000;
	expect(runTimeWords({ status: "running", startedAt }, now)).toBe(
		"12.0 s so far",
	);
	expect(runTimeWords({ status: "unknown", startedAt }, now)).toBe("—");
	expect(
		runTimeWords(
			{ status: "success", startedAt, endedAt: "2026-12-24T12:01:12.000Z" },
			now,
		),
	).toBe("1 min 12 s");
});

test("a cost not known is no zero; one known in part says so", () => {
	expect(costWordsOf({ calls: 3, cost: null, notPriced: 3 }).shown).toBe("—");
	expect(costWordsOf({ calls: 0, cost: 0, notPriced: 0 }).shown).toBe("$0");
	const part = costWordsOf({ calls: 3, cost: 0.5, notPriced: 1 });
	expect(part.shown).toBe("$0.50+");
	expect(part.title).toContain("1 of its 3 calls have no price");
});
