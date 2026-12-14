import { expect, test } from "bun:test";
import { apartIn } from "./what-it-found";

test("two counts differ by the share of their answers that pass, of however many", () => {
	expect(apartIn({ count: 60, of: 63 }, { count: 47, of: 63 })).toBe(21);
	expect(apartIn({ count: 37, of: 63 }, { count: 122, of: 126 })).toBe(-38);
	expect(apartIn({ count: 122, of: 126 }, { count: 244, of: 252 })).toBe(0);
});
