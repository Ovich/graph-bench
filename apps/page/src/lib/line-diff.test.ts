import { expect, test } from "bun:test";
import { lineDiffOf } from "./line-diff";

test("lines that differ only by their line ending are the same line; no change", () => {
	const before = "Your post e1.\n## needs\nends on the name.";
	const after = "Your post e1.\r\n## needs\r\nends on what the work produced.";
	const changed = lineDiffOf(before, after).filter((line) => line.sign !== " ");
	expect(changed).toEqual([
		{ sign: "-", text: "ends on the name." },
		{ sign: "+", text: "ends on what the work produced." },
	]);
});
