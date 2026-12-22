// T144: judging says its rate and its time left, over the last few minutes of answers; nothing until there is enough to tell.
import { expect, test } from "bun:test";
import { judgingPaceWords, replaysLeftWords } from "./stage-pace";

const MINUTE = 60_000;
const T0 = Date.parse("2026-12-22T22:00:00.000Z");

test("T144: judging's rate and time left, once a minute of answers tells it", () => {
	const key = "t144/rate";
	expect(judgingPaceWords(key, { done: 0, of: 400 }, T0)).toBe("");
	// half a minute in: too soon to tell, whatever came in
	expect(judgingPaceWords(key, { done: 30, of: 400 }, T0 + MINUTE / 2)).toBe(
		"",
	);
	expect(judgingPaceWords(key, { done: 50, of: 400 }, T0 + MINUTE)).toBe(
		", ~50/min, about 7 min left",
	);
	expect(judgingPaceWords(key, { done: 100, of: 400 }, T0 + 2 * MINUTE)).toBe(
		", ~50/min, about 6 min left",
	);
});

test("T144: the rate is the last few minutes', not the whole count's", () => {
	const key = "t144/window";
	judgingPaceWords(key, { done: 0, of: 1000 }, T0);
	// fast at first, then slow: ten minutes later the early burst is no part of it
	judgingPaceWords(key, { done: 500, of: 1000 }, T0 + MINUTE);
	for (let minute = 2; minute <= 10; minute++)
		judgingPaceWords(
			key,
			{ done: 500 + (minute - 1) * 10, of: 1000 },
			T0 + minute * MINUTE,
		);
	expect(judgingPaceWords(key, { done: 600, of: 1000 }, T0 + 11 * MINUTE)).toBe(
		", ~10/min, about 40 min left",
	);
});

test("T144: too few answers, or a new count, say nothing: never a wild number", () => {
	const few = "t144/few";
	judgingPaceWords(few, { done: 0, of: 40 }, T0);
	expect(judgingPaceWords(few, { done: 2, of: 40 }, T0 + 2 * MINUTE)).toBe("");
	const again = "t144/again";
	judgingPaceWords(again, { done: 0, of: 400 }, T0);
	expect(judgingPaceWords(again, { done: 50, of: 400 }, T0 + MINUTE)).not.toBe(
		"",
	);
	// a count started again from fewer is a new count
	expect(judgingPaceWords(again, { done: 0, of: 80 }, T0 + 2 * MINUTE)).toBe(
		"",
	);
});

test("V5-m6: at the same count the words are the same whenever read: told as of the count's last move", () => {
	const judging = "v5-m6/judging";
	judgingPaceWords(judging, { done: 0, of: 400 }, T0);
	const said = judgingPaceWords(judging, { done: 50, of: 400 }, T0 + MINUTE);
	expect(
		judgingPaceWords(judging, { done: 50, of: 400 }, T0 + 3 * MINUTE),
	).toBe(said);
	const replays = "v5-m6/replays";
	replaysLeftWords(replays, { done: 0, of: 18 }, T0);
	const left = replaysLeftWords(replays, { done: 3, of: 18 }, T0 + MINUTE);
	expect(left).toBe(", about 5 min left");
	expect(replaysLeftWords(replays, { done: 3, of: 18 }, T0 + 2 * MINUTE)).toBe(
		left,
	);
});
