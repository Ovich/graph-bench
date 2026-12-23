// D1-8: at a phone's width the versions' list keeps what each changed readable beside its name: the numbered marks go
// sideways at their own width, and no room is held for how far a version is (its words wrap over them, V2-12).
import { expect, test } from "bun:test";
import { experiment } from "./experiment.fixture";
import { criterionHeadsOf, versionColumnsOf } from "./version-list";

/** The list's width at 390 px, beside the folded rail. */
const PHONE = 314;

test("the heads stand by name with room, by number with less, and narrow where even numbers leave what changed under its least", () => {
	expect(criterionHeadsOf(1200, true, experiment.questions)).toBe("named");
	// SQ10: numbered, the main question's Confidence interval goes under the row; named, it is a column of 150 px
	expect(criterionHeadsOf(400, true, experiment.questions)).toBe("numbered");
	expect(criterionHeadsOf(PHONE, true, experiment.questions)).toBe("narrow");
	// before it is measured: as it always stood
	expect(criterionHeadsOf(undefined, true, experiment.questions)).toBe("named");
});

test("narrow: what changed leaves the columns for a line of its own under the row, the marks their number's width", () => {
	const columns = versionColumnsOf(experiment, true, "narrow");
	expect(columns.map(({ key }) => key)).not.toContain("what");
	expect(columns.find(({ key }) => key === "version")?.fills).toBe(true);
	const marks = columns.filter(({ key }) => key.startsWith("on "));
	expect(marks.map(({ width }) => width)).toEqual(
		experiment.questions.map(() => 40),
	);
});

test("numbered, as before: what changed is a column that gives way further, the marks keep room for how far a version is", () => {
	const columns = versionColumnsOf(experiment, true, "numbered");
	expect(columns.find(({ key }) => key === "what")?.least).toBe(100);
	expect(columns.find(({ key }) => key === "version")?.fills).toBeUndefined();
	const marks = columns.filter(({ key }) => key.startsWith("on "));
	expect(marks.map(({ width }) => width)).toEqual(
		experiment.questions.map(() =>
			Math.ceil(240 / experiment.questions.length),
		),
	);
});

// D1-8 reopened: at 390 the list's columns ran 390 px in its 314, the Comparisons head cut at the edge and the grid sideways.
test("narrow: how many comparisons gives way, so what stays fits the list's width at a phone's", () => {
	const columns = versionColumnsOf(experiment, true, "narrow");
	expect(columns.map(({ key }) => key)).not.toContain("comparisons");
	const version = 80;
	const least = columns
		.filter(({ key }) => key !== "version")
		.reduce(
			(sum, { least = 0, width = least }) => sum + Math.max(least, width),
			version,
		);
	expect(least).toBeLessThanOrEqual(PHONE);
});

test("numbered and named, alone, keep how many comparisons: nothing moves where there is room", () => {
	for (const heads of ["named", "numbered"] as const)
		expect(
			versionColumnsOf(experiment, true, heads).map(({ key }) => key),
		).toContain("comparisons");
});
