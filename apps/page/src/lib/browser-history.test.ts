// W-11: the place a page opens at: its link's own after the `#`; with none, the experiment under way the index opened it on.
import { afterEach, expect, test } from "bun:test";
import { hashOfKey, keyInAddress } from "./browser-history";

const opened = (url: string) => {
	const { hash, search } = new URL(url);
	(globalThis as { location?: unknown }).location = { hash, search };
};
afterEach(() => {
	delete (globalThis as { location?: unknown }).location;
});

test("with no place after its #, the experiment under way the index opened it on", () => {
	opened("http://localhost:47203/?at=exp%3A3");
	expect(keyInAddress()).toBe("exp:3");
});

test("the link's own place wins over the index's", () => {
	opened("http://localhost:47203/?at=exp%3A3#exp:5/compare:2");
	expect(keyInAddress()).toBe("exp:5/compare:2");
});

test("neither: none", () => {
	opened("http://localhost:47203/");
	expect(keyInAddress()).toBeUndefined();
});

test("L-5: the hash says a place as typed, and reads back to the key", () => {
	expect(hashOfKey("g/r12/0002?tool=calls")).toBe("g/r12/0002?tool=calls");
	expect(hashOfKey("exp:3/compare:2")).toBe("exp:3/compare:2");
	for (const key of [
		"my%20graph/r1?tool=cost",
		"a#b?tool=graph",
		"ü/r1?tool=x",
	]) {
		opened(`http://localhost:47203/#${hashOfKey(key)}`);
		expect(keyInAddress()).toBe(key);
	}
});
