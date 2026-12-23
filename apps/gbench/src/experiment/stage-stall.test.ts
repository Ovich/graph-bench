// W-3, T150: judging stalls past three times what each judgment took at its recent rate, never under 5 min, as replays do.
import { expect, test } from "bun:test";
import {
	judgingStalledWords,
	noProgressWords,
	replaysPaceWords,
} from "./stage-stall";

const MINUTE = 60_000;
const T0 = Date.parse("2026-12-22T22:00:00.000Z");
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

test("C3-3: replays none in for 5 min say no progress with their server's log, as of the later of the last in and the line's start", () => {
	const log = "C:\\h\\versions\\logs\\e98e98b.log";
	expect(noProgressWords(T0, T0, log, T0 + 4 * MINUTE)).toBeUndefined();
	expect(noProgressWords(T0, T0, log, T0 + 8 * MINUTE)).toBe(
		`, no progress for 8 min · its server's log: ${log}`,
	);
	// a line started again after a killed bench: its own start, never the last replay in hours before
	expect(
		noProgressWords(T0 - 120 * MINUTE, T0, log, T0 + 2 * MINUTE),
	).toBeUndefined();
	expect(noProgressWords(undefined, T0, undefined, T0 + 6 * MINUTE)).toBe(
		", no progress for 6 min",
	);
});

test("D4-2, V8-1: replays in flight, none in: their time as of the read grows, the estimate goes, then no progress with the log, those out counted", () => {
	const log = "C:\\h\\versions\\logs\\e98e98b.log";
	const pace = {
		leftWords: "",
		inFlight: 7,
		lastInMs: T0,
		lineBeganMs: T0 - 10 * MINUTE,
		eachMs: 1_000,
		serverLog: log,
	};
	expect(
		replaysPaceWords({ ...pace, leftWords: ", about 2 min left" }, T0 + 30_000),
	).toBe(", about 2 min left");
	expect(replaysPaceWords(pace, T0 + 1 * MINUTE)).toBe(
		" · 7 in flight for 1 min",
	);
	expect(replaysPaceWords(pace, T0 + 4 * MINUTE)).toBe(
		" · 7 in flight for 4 min",
	);
	expect(replaysPaceWords(pace, T0 + 5 * MINUTE)).toBe(
		`, no progress for 5 min · its server's log: ${log} · 7 in flight`,
	);
	// whole graphs, 3 min each: not stuck before 9 min
	expect(
		replaysPaceWords({ ...pace, eachMs: 3 * MINUTE }, T0 + 8 * MINUTE),
	).toBe(" · 7 in flight for 8 min");
});

test("D4-9: judge files of several versions waiting say how many each, so a stopped line's own count is found in them", async () => {
	const { judgeFilesWaitingWords } = await import("./overview");
	expect(judgeFilesWaitingWords([{ version: "v2", files: 4 }])).toBe(
		"4 judge files waiting: gbench judge",
	);
	expect(
		judgeFilesWaitingWords([
			{ version: "v2", files: 92 },
			{ version: "v1", files: 3 },
		]),
	).toBe("95 judge files waiting (92 of v2, 3 of v1): gbench judge");
});
