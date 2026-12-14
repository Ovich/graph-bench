import { expect, test } from "bun:test";
import { dollarsOf } from "./amount-words";

// D32: the page's money is the CLI's, digit for digit (R2: `$0.012` and `$1e-7` once differed).
test("dollars read as the CLI prints them, in every band", () => {
	expect(
		[0, 1e-7, 0.0000385, 0.0019, 0.012, 0.123, 1.234, 12.3].map(dollarsOf),
	).toEqual([
		"$0.00",
		"$0.00000010",
		"$0.000039",
		"$0.0019",
		"$0.012",
		"$0.12",
		"$1.23",
		"$12.30",
	]);
});
