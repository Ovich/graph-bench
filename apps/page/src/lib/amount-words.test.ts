import { expect, test } from "bun:test";
import { dollarsOf, spentOf } from "./amount-words";

// D32: the page's money is the CLI's, digit for digit (R2: `$0.012` and `$1e-7` once differed).
test("dollars read as the CLI prints them, in every band", () => {
	expect(
		[0, 1e-7, 0.0000385, 0.0019, 0.012, 0.123, 1.234, 12.3].map(dollarsOf),
	).toEqual([
		"$0.00",
		"$0.000000100",
		"$0.0000385",
		"$0.00190",
		"$0.0120",
		"$0.123",
		"$1.23",
		"$12.30",
	]);
});

test("what was spent is said in four decimals at most, and never as nothing", () => {
	expect([0, 0.00004, 0.000792, 0.0756, 0.3276, 1.5624].map(spentOf)).toEqual([
		"$0.00",
		"< $0.0001",
		"$0.0008",
		"$0.0756",
		"$0.328",
		"$1.56",
	]);
});
