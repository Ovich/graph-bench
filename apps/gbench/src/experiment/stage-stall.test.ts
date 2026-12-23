// W-3, T150: judging stalls past three times what each judgment took at its recent rate, never under 5 min; replays say no
// progress past 3 min, before a replay's run limit ends the line (C3-3).
import { expect, test } from "bun:test";
import { REPLAY_RUN_LIMIT_S } from "../replay/consts";
import {
	judgingStalledWords,
	noProgressAfterMs,
	noProgressWords,
	quietMsOf,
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

test("C3-3: replays none in for 3 min say no progress with their server's log and those in flight, as of the later of the last in and the line's start", () => {
	const log = "C:\\h\\versions\\logs\\e98e98b.log";
	const servers = [{ version: "v1", log }];
	expect(noProgressWords({ quietMs: 8 * MINUTE, servers, inFlight: 7 })).toBe(
		`no progress for 8 min · its server's log: ${log} · 7 in flight`,
	);
	expect(
		noProgressWords({
			quietMs: 6 * MINUTE,
			servers: [{ version: "v1", log: undefined }],
			inFlight: 0,
		}),
	).toBe("no progress for 6 min");
	// a line started again after a killed bench: its own start, never the last replay in hours before
	expect(quietMsOf(T0 - 120 * MINUTE, T0, T0 + 2 * MINUTE)).toBe(2 * MINUTE);
});

test("V8-1: every stalled server named, the original's too, each with its log", () => {
	expect(
		noProgressWords({
			quietMs: 4 * MINUTE,
			servers: [
				{ version: "v1", log: "C:/h/v1.log" },
				{ version: "original", log: "C:/h/o.log" },
			],
			inFlight: 7,
		}),
	).toBe(
		"no progress for 4 min · their servers' logs: v1's C:/h/v1.log, original's C:/h/o.log · 7 in flight",
	);
});

test("C3-3: no progress is said before a replay's run limit ends the line: at 3 min, three times the pace when longer, never past a minute before the limit", () => {
	expect(noProgressAfterMs(1_000)).toBe(3 * MINUTE);
	expect(noProgressAfterMs(70_000)).toBe(210_000);
	expect(noProgressAfterMs(3 * MINUTE)).toBeLessThan(REPLAY_RUN_LIMIT_S * 1000);
});

test("D4-2, V8-1: replays in flight, none in: their time as of the read grows, the estimate goes, then no progress with the logs, those out counted", () => {
	const log = "C:\\h\\versions\\logs\\e98e98b.log";
	const pace = {
		leftWords: "",
		inFlight: 7,
		lastInMs: T0,
		lineBeganMs: T0 - 10 * MINUTE,
		eachMs: 1_000,
		servers: [{ version: "v1", log }],
	};
	expect(
		replaysPaceWords({ ...pace, leftWords: ", about 2 min left" }, T0 + 30_000),
	).toBe(", about 2 min left");
	expect(replaysPaceWords(pace, T0 + 1 * MINUTE)).toBe(
		" · 7 in flight for 1 min",
	);
	expect(replaysPaceWords(pace, T0 + 2 * MINUTE)).toBe(
		" · 7 in flight for 2 min",
	);
	expect(replaysPaceWords(pace, T0 + 3 * MINUTE)).toBe(
		`, no progress for 3 min · its server's log: ${log} · 7 in flight`,
	);
	// whole graphs, 70 s each: not stuck before three times that
	expect(replaysPaceWords({ ...pace, eachMs: 70_000 }, T0 + 3 * MINUTE)).toBe(
		" · 7 in flight for 3 min",
	);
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
