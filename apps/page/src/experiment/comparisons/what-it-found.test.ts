import { expect, test } from "bun:test";
import { apartIn } from "./what-it-found";

test("two counts of as many differ by a number, others by their shares", () => {
	expect(apartIn({ count: 30, of: 63 }, { count: 36, of: 63 })).toBe("6 fewer");
	expect(apartIn({ count: 36, of: 63 }, { count: 36, of: 63 })).toBe(
		"the same",
	);
	expect(apartIn({ count: 37, of: 63 }, { count: 122, of: 126 })).toBe(
		"59% against 97%",
	);
	expect(apartIn({ count: 122, of: 126 }, { count: 244, of: 252 })).toBe(
		"the same",
	);
});
