import { expect, test } from "bun:test";
import { parsesKept } from "./parses-kept";

test("P-2: a text parsed again comes from memory until it changes; past the bound the oldest kept goes", () => {
	const kept = parsesKept<{ v: number }>(30);
	const first = kept.parsed(1, '{"v":1,"pad":"aaaaaa"}');
	expect(kept.parsed(1, '{"v":1,"pad":"aaaaaa"}')).toBe(first);
	expect(kept.parsed(1, '{"v":2,"pad":"aaaaaa"}')).toEqual({
		v: 2,
		pad: "aaaaaa",
	} as never);
	const second = kept.parsed(2, '{"v":3,"pad":"bbbbbb"}');
	// two texts of 22 characters pass 30: the first goes, the newest stays
	expect(kept.parsed(2, '{"v":3,"pad":"bbbbbb"}')).toBe(second);
	expect(kept.parsed(1, '{"v":2,"pad":"aaaaaa"}')).not.toBe(first);
	// one past the bound alone is parsed, never kept
	const large = `{"v":4,"pad":"${"c".repeat(40)}"}`;
	expect(kept.parsed(3, large)).not.toBe(kept.parsed(3, large));
});
