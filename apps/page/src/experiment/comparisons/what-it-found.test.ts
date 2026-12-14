import { expect, test } from "bun:test";
import { sharesOf } from "./what-it-found";

test("two counts of however many answers are told as the share that passes, the other's first", () => {
	expect(sharesOf({ count: 60, of: 63 }, { count: 56, of: 126 })).toEqual([
		44, 95,
	]);
	expect(sharesOf({ count: 122, of: 126 }, { count: 244, of: 252 })).toEqual([
		97, 97,
	]);
});
