import { expect, test } from "bun:test";
import { shareByKey, shareIn, WHOLE } from "./share";

test("the line rests where it is let go; either side keeps its least, and past the list's least the side takes all", () => {
	const frame = 1000;
	expect([47.3, 55, 61.9].map((share) => shareIn(share, frame))).toEqual([
		47.3, 55, 61.9,
	]);
	expect(shareIn(12, frame)).toBe(40);
	expect(shareIn(62.1, frame)).toBe(WHOLE);
	expect(shareIn(130, frame)).toBe(WHOLE);
});

test("an arrow moves it by a little; from the whole width → brings the list back", () => {
	const frame = 1000;
	expect(shareByKey(50, "ArrowLeft", frame)).toBe(52);
	expect(shareByKey(50, "ArrowRight", frame)).toBe(48);
	expect(shareByKey(61, "ArrowLeft", frame)).toBe(WHOLE);
	expect(shareByKey(WHOLE, "ArrowLeft", frame)).toBe(WHOLE);
	expect(shareByKey(WHOLE, "ArrowRight", frame)).toBe(62);
	expect(shareByKey(50, "Enter", frame)).toBeUndefined();
});
