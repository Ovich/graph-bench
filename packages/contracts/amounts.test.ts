// Dollars as both sides write them: a column of the page and the CLI's line say an amount alike (V3-10).
import { expect, test } from "bun:test";
import { columnDecimalsOf, columnDollarsText, dollarsText } from "./amounts";

test("V3-10: a column's amount under a hundredth of a cent reads `< $0.0001`, as the CLI says it, never `$0.000014`", () => {
	const column = [0.000014, 0.00003];
	const decimals = columnDecimalsOf(column);
	expect(column.map((each) => columnDollarsText(each, decimals))).toEqual([
		"< $0.0001",
		"< $0.0001",
	]);
	expect(column.map(dollarsText)).toEqual(["< $0.0001", "< $0.0001"]);
});

test("V3-10: an amount alone in its column is the CLI's two figures, `$0.00010` and `$0.00015`", () => {
	for (const amount of [0.0001, 0.00015])
		expect(columnDollarsText(amount, columnDecimalsOf([amount]))).toBe(
			dollarsText(amount),
		);
});

test("a column keeps its points in line: decimals set by its largest amount, none at zero", () => {
	const decimals = columnDecimalsOf([0.012, 0.5]);
	expect(decimals).toBe(4);
	expect(columnDollarsText(0.012, decimals)).toBe("$0.0120");
	expect(columnDollarsText(0, decimals)).toBe("$0");
	expect(columnDollarsText(0.00004, columnDecimalsOf([12]))).toBe("< $0.0001");
	expect(columnDollarsText(0.004, columnDecimalsOf([12]))).toBe("< $0.01");
});
