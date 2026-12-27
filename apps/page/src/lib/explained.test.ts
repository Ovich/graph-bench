import { expect, test } from "bun:test";
import { tipTopOf } from "./explained";

test("a tip is whole in the window: where it was put, else on the other side of its word, else as near as it can be", () => {
	const beside = { top: 440, bottom: 460 };
	expect(tipTopOf({ top: 466, beside }, 200, 730)).toBe(466);
	// under its word it would run past the foot: over it
	expect(tipTopOf({ top: 466, beside }, 330, 730)).toBe(104);
	expect(tipTopOf({ bottom: 296, beside }, 200, 730)).toBe(234);
	// on neither side: up from the foot
	expect(tipTopOf({ top: 466, beside }, 500, 730)).toBe(222);
	expect(tipTopOf({ top: 466, beside }, 900, 730)).toBe(8);
});
