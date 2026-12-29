import { expect, test } from "bun:test";
import {
	boundsOf,
	dayRangeOf,
	isGoingOn,
	isIn,
	isOverDays,
	movesIn,
	rangeInAddress,
	rangeOf,
	rangeOfAddress,
	rangeReaching,
	rangeWordsOf,
	type TimeRange,
} from "./time-range";

const NOW = new Date(2026, 11, 25, 14, 32, 8);
const local = (...at: [number, number, number, number?, number?]) =>
	new Date(at[0], at[1] - 1, at[2], at[3] ?? 0, at[4] ?? 0).toISOString();
const DEC_24: TimeRange = { from: "2026-12-24T14:00", to: "2026-12-24T15:30" };

test("today is from local midnight to the next, and goes on", () => {
	expect(boundsOf({ when: "today" }, NOW)).toEqual({
		from: local(2026, 12, 25),
		to: local(2026, 12, 26),
	});
	expect(movesIn({ when: "today" }, NOW)).toBe(
		Date.parse(local(2026, 12, 26)) - NOW.getTime(),
	);
});

test("yesterday ends where today begins; seven days are today and the six before", () => {
	expect(boundsOf({ when: "yesterday" }, NOW)).toEqual({
		from: local(2026, 12, 24),
		to: local(2026, 12, 25),
	});
	expect(boundsOf({ when: "last-7-days" }, NOW).from).toBe(local(2026, 12, 19));
});

test("the last minutes are never fewer than said, move each minute, and go on", () => {
	const five: TimeRange = { lastMinutes: 5 };
	const { from } = boundsOf(five, NOW);
	expect(from).toBe(local(2026, 12, 25, 14, 27));
	expect(boundsOf(five, new Date(NOW.getTime() + 40_000)).from).toBe(from);
	expect(boundsOf(five, new Date(NOW.getTime() + 60_000)).from).toBe(
		local(2026, 12, 25, 14, 28),
	);
	expect(movesIn(five, NOW)).toBe(52_000);
	expect(isGoingOn(five)).toBe(true);
});

test("a moment is reached by a few more minutes where minutes are asked for, else by its day", () => {
	const five: TimeRange = { lastMinutes: 5 };
	const at = local(2026, 12, 25, 14, 20);
	expect(rangeReaching(at, five, NOW)).toEqual({ lastMinutes: 15 });
	expect(rangeReaching(at, { when: "yesterday" }, NOW)).toEqual({
		when: "today",
	});
	expect(rangeReaching(local(2026, 12, 25, 9), five, NOW)).toEqual({
		when: "today",
	});
});

test("minutes of an address: the step that holds them, at most an hour; the last hour of an old one is sixty", () => {
	const read = (when: string) => rangeOfAddress(new URLSearchParams({ when }));
	expect(read("last-10-minutes")).toEqual({ lastMinutes: 10 });
	expect(read("last-17-minutes")).toEqual({ lastMinutes: 30 });
	expect(read("last-0-minutes")).toEqual({ lastMinutes: 5 });
	expect(read("last-900-minutes")).toEqual({ lastMinutes: 60 });
	expect(read("last-hour")).toEqual({ lastMinutes: 60 });
});

test("a from and a to stand", () => {
	expect(boundsOf(DEC_24, NOW)).toEqual({
		from: local(2026, 12, 24, 14),
		to: local(2026, 12, 24, 15, 30),
	});
	expect(movesIn(DEC_24, NOW)).toBeUndefined();
});

test("a run started at midnight is the new day's", () => {
	const today = boundsOf({ when: "today" }, NOW);
	expect(isIn(local(2026, 12, 25), today)).toBe(true);
	expect(isIn(local(2026, 12, 26), today)).toBe(false);
});

test("whether the day must be said", () => {
	expect(isOverDays(boundsOf({ when: "today" }, NOW))).toBe(false);
	expect(isOverDays(boundsOf(DEC_24, NOW))).toBe(false);
	expect(isOverDays(boundsOf({ when: "last-7-days" }, NOW))).toBe(true);
	expect(
		isOverDays(
			boundsOf({ from: "2026-12-23T23:00", to: "2026-12-24T01:00" }, NOW),
		),
	).toBe(true);
});

test("the day of a run: today goes on, another stands", () => {
	expect(dayRangeOf(local(2026, 12, 25, 9), NOW)).toEqual({ when: "today" });
	expect(dayRangeOf(local(2026, 12, 24, 23, 59), NOW)).toEqual({
		from: "2026-12-24T00:00",
		to: "2026-12-25T00:00",
	});
});

test("a range in words", () => {
	const words = (range: TimeRange) => rangeWordsOf(range, NOW);
	expect(words({ when: "today" })).toBe("Today");
	expect(words({ lastMinutes: 5 })).toBe("Last 5 minutes");
	expect(words({ lastMinutes: 60 })).toBe("Last hour");
	expect(words(DEC_24)).toBe("24 Dec 14:00 – 15:30");
	expect(words(dayRangeOf(local(2026, 12, 24, 9), NOW))).toBe("24 Dec");
	expect(words({ from: "2026-12-22T00:00", to: "2026-12-25T00:00" })).toBe(
		"22 Dec – 24 Dec",
	);
	expect(words({ from: "2026-12-23T22:00", to: "2026-12-24T02:00" })).toBe(
		"23 Dec 22:00 – 24 Dec 02:00",
	);
	expect(words({ from: "2025-12-24T22:00", to: "2025-12-25T00:00" })).toBe(
		"24 Dec 2025 22:00 – 24:00",
	);
});

test("the address says a range and reads it back", () => {
	for (const range of [
		{ when: "everything" } as const,
		{ lastMinutes: 30 },
		DEC_24,
	])
		expect(rangeOfAddress(new URLSearchParams(rangeInAddress(range)))).toEqual(
			range,
		);
	expect(
		rangeOfAddress(new URLSearchParams("from=2026-12-24&to=2026-12-25")),
	).toEqual({ from: "2026-12-24T00:00", to: "2026-12-25T00:00" });
	for (const none of ["", "when=soon", "from=2026-12-24", "from=b&to=a"])
		expect(rangeOfAddress(new URLSearchParams(none))).toBeUndefined();
});

test("an end before its start is said, never asked", () => {
	expect(rangeOf("2026-12-24T15:00", "2026-12-24T14:00")).toEqual({
		problem: "the end must be after the start",
	});
	expect(rangeOf("", "2026-12-24T14:00")).toHaveProperty("problem");
});
