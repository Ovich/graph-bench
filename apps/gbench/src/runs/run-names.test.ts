// D14: run names; D15: next lines quote @ values.
import { expect, test } from "bun:test";
import { fileHint, gbenchLine } from "./next-lines";
import { labelRefusal, nextRunName } from "./run-names";

test("a label that reads as a number, r<n>, a graph_id, @… or a taken name is refused; r<n> counts per graph", () => {
	const graphs = ["review_js", "agent_js"];
	for (const label of ["42", "r7", "review_js", "@last", "first"])
		expect(labelRefusal(label, graphs, ["first"])).toBeDefined();
	expect(labelRefusal("first-try", graphs, ["first"])).toBeUndefined();
	expect(nextRunName([])).toBe("r1");
	expect(nextRunName(["r1", "first", "r3"])).toBe("r4");
});

test("a next line single-quotes values starting with @", () => {
	expect(gbenchLine("run", "review_js", "--input", "@example")).toBe(
		"gbench run review_js --input '@example'",
	);
	expect(gbenchLine("show", "@interrupted")).toBe("gbench show '@interrupted'");
});

test("malformed inline JSON's file form is a hint line, never a gbench next: with a file that may not exist (v1-F3)", () => {
	const hint = fileHint("run review_js", "--input-file");
	expect(hint.startsWith("gbench")).toBe(false);
	expect(hint).toBe(
		"give JSON from a file: gbench run review_js --input-file <path>",
	);
});
