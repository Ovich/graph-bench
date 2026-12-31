// Which reader serves which criteria: several share one, none is said, a check reads for itself.
import { expect, test } from "bun:test";
import { whoReadsWhat } from "./who-reads-what";

const asked = (
	name: string,
	reader?: string,
	grader: "pairwise" | "programmatic" = "pairwise",
) => ({ name, grader, ...(reader ? { reader } : {}) });

test("criteria on one reader together, one with none marked, the file's own said, a check left out", () => {
	expect(
		whoReadsWhat(
			[
				asked("says when", "./readers/summary.mjs"),
				asked("kind", "./readers/summary.mjs"),
				asked("tone"),
				asked("length", undefined, "programmatic"),
			],
			{ common: "./readers/summary.mjs" },
		),
	).toBe(
		"what judges read: summary for says when, kind (the file's own read:) · the whole output for tone (no reader named)",
	);
	expect(
		whoReadsWhat([asked("length", undefined, "programmatic")]),
	).toBeUndefined();
});

test("how much each gives, once read", () => {
	const text = (length: number) => ({
		sample: "s",
		readings: ["facts"],
		text: "x".repeat(length),
	});
	expect(
		whoReadsWhat([asked("facts", "./readers/sources.mjs")], {
			readTexts: [text(8_300), text(7_800)],
		}),
	).toBe("what judges read: sources for facts (about 8,100 characters)");
});
