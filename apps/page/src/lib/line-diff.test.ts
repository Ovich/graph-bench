import { expect, test } from "bun:test";
import { lineDiffOf, lineEndingsOf } from "./line-diff";

test("lines that differ only by their line ending are the same line; the change is said once", () => {
	const before = "Your post e1.\n## needs\nends on the name.";
	const after = "Your post e1.\r\n## needs\r\nends on what the work produced.";
	const changed = lineDiffOf(before, after).filter((line) => line.sign !== " ");
	expect(changed).toEqual([
		{ sign: "-", text: "ends on the name." },
		{ sign: "+", text: "ends on what the work produced." },
	]);
	expect(lineEndingsOf(before, after)).toBe(
		"line endings: LF → CRLF on 2 lines",
	);
	expect(lineEndingsOf(after, before)).toBe(
		"line endings: CRLF → LF on 2 lines",
	);
	expect(lineEndingsOf(before, before)).toBeUndefined();
});
