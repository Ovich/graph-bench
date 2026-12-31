// T150: one time left for every count under way, replays and judging alike, told from the times its records hold: the
// recent rate (the last 5 min up to the read, or since the stage started if shorter), with how it was told; nothing before
// 2 are in; stale once none came in for long (D4-2).
import { expect, test } from "bun:test";
import { inFlightWords, paceWordsOf, timeLeftOf } from "./reading/stage-pace";

const MINUTE = 60_000;
const T0 = Date.parse("2026-12-22T22:00:00.000Z");
const at = (...minutes: number[]) => minutes.map((each) => T0 + each * MINUTE);

test("T150: estimating until 2 are in", () => {
	expect(
		timeLeftOf({ startedAt: T0, doneAt: [], toGo: 57, unit: "replay" }),
	).toEqual({ words: "estimating…", how: "told once 2 replays are in" });
	expect(
		timeLeftOf(
			{
				startedAt: T0,
				doneAt: at(1),
				toGo: 56,
				unit: "answer",
				replaysToGo: 19,
			},
			T0 + 1.5 * MINUTE,
		),
	).toEqual({ words: "estimating…", how: "told once 2 answers are in" });
});

test("T150: since the stage started while that is shorter than 5 min", () => {
	expect(
		timeLeftOf(
			{ startedAt: T0, doneAt: at(1, 2), toGo: 19, unit: "replay" },
			T0 + 2 * MINUTE,
		),
	).toMatchObject({
		words: "about 19 min left",
		how: "19 replays to go at 1 a minute (since it started)",
	});
});

test("T150: the recent rate, the last 5 min, follows a slowdown", () => {
	// fast at first, 10 a minute, then 1 a minute for the last 5 min
	const fast = Array.from({ length: 50 }, (_, i) => T0 + (i + 1) * 6_000);
	const slow = at(6, 7, 8, 9, 10);
	expect(
		timeLeftOf(
			{
				startedAt: T0,
				doneAt: [...fast, ...slow],
				toGo: 13,
				unit: "replay",
			},
			T0 + 10 * MINUTE,
		),
	).toMatchObject({
		words: "about 13 min left",
		how: "13 replays to go at 1 a minute (the last 5 min)",
	});
	expect(
		timeLeftOf(
			{
				startedAt: T0,
				doneAt: [...at(1, 2, 3), T0 + 3.75 * MINUTE],
				toGo: 19,
				unit: "replay",
			},
			T0 + 3.75 * MINUTE,
		).how,
	).toBe("19 replays to go at 1.1 a minute (since it started)");
});

test("V5-m6, D4-2: told as of the last one in while that is recent: a read 30 s later at the same count says the same", () => {
	const count = {
		startedAt: T0,
		doneAt: Array.from({ length: 50 }, (_, i) => T0 + (i + 1) * 6_000),
		toGo: 50,
		unit: "replay",
	} as const;
	const said = timeLeftOf(count, T0 + 5 * MINUTE);
	expect(said).toMatchObject({
		words: "about 5 min left",
		how: "50 replays to go at 10 a minute (since it started)",
	});
	expect(timeLeftOf(count, T0 + 5.5 * MINUTE)).toEqual(said);
});

test("D4-2: none in for a minute, or three times what each took, the estimate goes stale: no time left, how long none came in", () => {
	const count = {
		startedAt: T0,
		doneAt: Array.from({ length: 50 }, (_, i) => T0 + (i + 1) * 6_000),
		toGo: 50,
		unit: "replay",
	} as const;
	expect(timeLeftOf(count, T0 + 6 * MINUTE)).toEqual({
		words: "no estimate",
		how: "none in for 1 min",
		isStale: true,
	});
	expect(timeLeftOf(count, T0 + 9 * MINUTE).how).toBe("none in for 4 min");
	expect(paceWordsOf(timeLeftOf(count, T0 + 9 * MINUTE))).toBe("");
	// a line started again a minute ago: none stale before its own minute passes
	expect(
		timeLeftOf({ ...count, lineBeganAt: T0 + 8.5 * MINUTE }, T0 + 9 * MINUTE)
			.words,
	).toBe("about 5 min left");
	// slow ones, 3 min each, stand 9 min before their estimate goes stale
	const slow = { ...count, doneAt: at(3, 6, 9) };
	expect(timeLeftOf(slow, T0 + 17 * MINUTE).words).toBe("about 125 min left");
	expect(timeLeftOf(slow, T0 + 18 * MINUTE).words).toBe("no estimate");
});

test("D4-2: 7 in flight for as long as none came in, growing with the clock", () => {
	expect(inFlightWords(7, 30_000)).toBe("");
	expect(inFlightWords(7, 1 * MINUTE)).toBe(" · 7 in flight for 1 min");
	expect(inFlightWords(7, 4.5 * MINUTE)).toBe(" · 7 in flight for 4 min");
	expect(inFlightWords(0, 4 * MINUTE)).toBe("");
});

test("V8-8: the rate is the line's own: what came in before it began, an earlier line's, is never counted", () => {
	const earlier = Array.from({ length: 100 }, (_, i) => T0 + i * 600);
	const count = {
		startedAt: T0,
		doneAt: [...earlier, ...at(10.5, 11)],
		toGo: 100,
		unit: "replay",
		lineRecordedAt: T0 + 10 * MINUTE,
	} as const;
	// V8-8: a rate of this line's says so, never "since it started"
	expect(timeLeftOf(count, T0 + 11 * MINUTE)).toMatchObject({
		words: "about 50 min left",
		how: "100 replays to go at 2 a minute (since this line began)",
	});
	// 101 in, one of them this line's: estimating, said as this line's count, never "once 2 are in"
	expect(
		timeLeftOf(
			{ ...count, doneAt: [...earlier, ...at(10.5)] },
			T0 + 10.6 * MINUTE,
		),
	).toEqual({
		words: "estimating…",
		how: "told once this line has 2 replays in",
	});
});
