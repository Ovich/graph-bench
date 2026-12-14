// The side's three widths: where a drag rests, and what a key does.
import { expect, test } from "bun:test";
import { type Share, stepFrom, stepNearest } from "./share";

test("a drag rests at the nearest of the three widths, past either end too", () => {
	expect([10, 44, 51, 53, 79, 81, 130].map(stepNearest)).toEqual([
		44, 44, 44, 60, 60, 100, 100,
	]);
});

test("← gives the side more, → less, and at an end it stays; another key does nothing", () => {
	const walk = (keys: string[], from: Share) =>
		keys.reduce((share, key) => stepFrom(share, key) ?? share, from);
	expect(walk(["ArrowLeft"], 44)).toBe(60);
	expect(walk(["ArrowLeft", "ArrowLeft", "ArrowLeft"], 44)).toBe(100);
	expect(walk(["ArrowRight", "ArrowRight", "ArrowRight"], 100)).toBe(44);
	expect(stepFrom(60, "Enter")).toBeUndefined();
});
