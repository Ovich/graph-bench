import { expect, test } from "bun:test";
import { parseOlderThan } from "./older-than";

test("--older-than takes an integer above 0 and m, h, d or w; anything else is refused", () => {
	expect(parseOlderThan("30m")).toBe(30 * 60_000);
	expect(parseOlderThan("36h")).toBe(36 * 3_600_000);
	expect(parseOlderThan("1d")).toBe(86_400_000);
	expect(parseOlderThan("2w")).toBe(2 * 604_800_000);
	for (const refused of ["x", "0d", "1y", "-1d", "1.5d", "d", ""])
		expect(parseOlderThan(refused)).toBeNull();
});
