// T150: one time left for every count under way, replays and judging alike, told from the times its records hold: the
// recent rate (the last 5 min, or since the stage started if shorter), with how it was told; nothing before 2 are in.
// W-3: judging stalls past three times what each judgment took at its recent rate, never under 5 min, as replays do.
import { expect, test } from "bun:test";
import { judgingStalledWords, timeLeftOf } from "./stage-pace";

const MINUTE = 60_000;
const T0 = Date.parse("2026-12-22T22:00:00.000Z");
const at = (...minutes: number[]) => minutes.map((each) => T0 + each * MINUTE);

test("T150: estimating until 2 are in", () => {
	expect(
		timeLeftOf({ startedAt: T0, doneAt: [], toGo: 57, unit: "replay" }),
	).toEqual({ words: "estimating…", how: "told once 2 replays are in" });
	expect(
		timeLeftOf({ startedAt: T0, doneAt: at(1), toGo: 56, unit: "judgment" }),
	).toEqual({ words: "estimating…", how: "told once 2 judgments are in" });
});

test("T150: since the stage started while that is shorter than 5 min", () => {
	expect(
		timeLeftOf({ startedAt: T0, doneAt: at(1, 2), toGo: 19, unit: "replay" }),
	).toMatchObject({
		words: "about 19 min left",
		how: "19 replays to go at 1 a minute (since it started)",
		perMinute: 1,
	});
});

test("T150: the recent rate, the last 5 min, follows a slowdown", () => {
	// fast at first, 10 a minute, then 1 a minute for the last 5 min
	const fast = Array.from({ length: 50 }, (_, i) => T0 + (i + 1) * 6_000);
	const slow = at(6, 7, 8, 9, 10);
	expect(
		timeLeftOf({
			startedAt: T0,
			doneAt: [...fast, ...slow],
			toGo: 13,
			unit: "replay",
		}),
	).toMatchObject({
		words: "about 13 min left",
		how: "13 replays to go at 1 a minute (the last 5 min)",
	});
	expect(
		timeLeftOf({
			startedAt: T0,
			doneAt: [...at(1, 2, 3), T0 + 3.75 * MINUTE],
			toGo: 19,
			unit: "replay",
		}).how,
	).toBe("19 replays to go at 1.1 a minute (since it started)");
});

test("T150: told as of the last one in, from its records alone: a new process, or a read later, says the same", () => {
	const count = {
		startedAt: T0,
		doneAt: at(1, 2, 3),
		toGo: 30,
		unit: "judgment",
	} as const;
	const said = timeLeftOf(count);
	expect(timeLeftOf({ ...count })).toEqual(said);
	expect(said.words).toBe("about 30 min left");
});

const since = new Date(T0).toISOString();

test("W-3: no rate told yet, judging stalls past 5 min", () => {
	expect(judgingStalledWords(since, T0 + 4 * MINUTE)).toBe("");
	expect(judgingStalledWords(since, T0 + 6 * MINUTE)).toBe(
		" · stalled 6 min on the judging agent: gbench judge",
	);
});

test("T150: slow judgments, 3 min each at the recent rate, stall only past 9 min", () => {
	const perMinute = 1 / 3;
	expect(judgingStalledWords(since, T0 + 6 * MINUTE, perMinute)).toBe("");
	expect(judgingStalledWords(since, T0 + 10 * MINUTE, perMinute)).toBe(
		" · stalled 10 min on the judging agent: gbench judge",
	);
	// fast judgments never stall under the 5 min floor
	expect(judgingStalledWords(since, T0 + 4 * MINUTE, 50)).toBe("");
});
