import { expect, test } from "bun:test";
import { momentOf, wholeMomentOf } from "./local-time";

test("a moment is its time today, with the day before it on another day", () => {
	const now = new Date(2026, 11, 14, 15, 0);
	const at = (day: number) => new Date(2026, 11, day, 14, 47).toISOString();
	expect(momentOf(at(14), now)).toEqual({ time: "14:47" });
	const other = momentOf(at(13), now);
	expect(other.time).toBe("14:47");
	expect(other.day).toContain("13");
	expect(wholeMomentOf(at(13))).toContain("2026");
});
