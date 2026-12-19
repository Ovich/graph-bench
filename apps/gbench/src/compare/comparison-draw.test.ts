// What a judge could lean on is left to chance: the side each version is shown on, pair by pair and reversed in the second
// file, the order a single grader reads outputs in; and few of them a file.
import { expect, test } from "bun:test";
import type { RubricCriterion } from "@graph-bench/contracts";
import type { JudgeFileRecord, SampleRecord } from "../records";
import { drawComparison } from "./comparison-draw";

/** 12 cases, 3 samples each. */
const samplesOf = (version: string): SampleRecord[] =>
	Array.from({ length: 36 }, (_, at) => {
		const caseName = `c${Math.floor(at / 3)}`;
		return {
			id: `exp:1/${caseName}/${version}/${at % 3}`,
			caseName,
			version,
			commit: "abc1234",
			nodes: [{ node: "reply", output: `${version} says ${at}` }],
			sources: {},
			calls: [],
			cost: 0,
			cache: { read: 0, write: 0 },
			ms: 1,
			at: "2026-01-01T00:00:00.000Z",
		};
	});

const criteria: RubricCriterion[] = [
	{ name: "tone", asks: "Which reads warmer?", grader: "pairwise", nodes: "*" },
	{ name: "facts", asks: "Is it true?", grader: "single", nodes: "*" },
];

const drawnOf = (a: string, b: string) =>
	drawComparison({
		experiment: 1,
		set: "tuning",
		a,
		b,
		criteria,
		isChecksOnly: false,
		folder: "judge",
		samples: { a: samplesOf(a), b: samplesOf(b) },
		scripts: { recordsFolder: "none", self: [] },
	});

type Of<G> = Extract<JudgeFileRecord, { grader: G }>;
const filesOf = <G extends "pairwise" | "single">(
	files: JudgeFileRecord[],
	grader: G,
) => files.filter((file): file is Of<G> => file.grader === grader);

test("pairwise: at most 10 pairs a file, each pair's side by lot and turned round in the second file", () => {
	const { setup, texts } = drawnOf("old", "new");
	const files = filesOf(setup.files, "pairwise");
	expect(files.map((file) => file.items.length)).toEqual([
		10, 10, 10, 10, 10, 10, 6, 6,
	]);
	for (let at = 0; at < files.length; at += 2)
		expect(files[at]?.items.map(({ pair, first }) => [pair, first])).toEqual(
			files[at + 1]?.items.map(({ pair, first }) => [
				pair,
				first === "a" ? "b" : "a",
			]) as [string, "a" | "b"][],
		);
	const firsts = files
		.filter((_, at) => at % 2 === 0)
		.flatMap((file) => file.items.map(({ first }) => first));
	expect(new Set(firsts).size).toBe(2);
	// the side kept is the side shown
	for (const file of files)
		for (const { id, first } of file.items)
			expect(
				texts.get(file.path)?.split(`${id}\n  output A:\n    `)[1],
			).toMatch(first === "a" ? /^old/ : /^new/);
});

test("single: at most 20 outputs a file, whichever version's first; a self-check's second reading in another order", () => {
	const files = filesOf(drawnOf("old", "new").setup.files, "single");
	expect(files.map((file) => file.items.length)).toEqual([18, 18, 18, 18]);
	// a case's outputs are one judge's
	const casesOf = files.map(
		(file) =>
			new Set(file.items.map(({ samples }) => samples[0]?.split("/")[1])),
	);
	expect(casesOf.reduce((sum, each) => sum + each.size, 0)).toBe(12);
	// the version read first in its case, over enough draws that chance alone cannot give one of them every time
	const readFirst = [1, 2, 3, 4].flatMap(() => {
		const read = filesOf(drawnOf("old", "new").setup.files, "single")
			.flatMap((file) => file.items)
			.map(({ samples }) => (samples[0] ?? "").split("/"));
		return [...Map.groupBy(read, ([, of]) => of).values()].map(
			([first]) => first?.[2],
		);
	});
	expect(new Set(readFirst)).toEqual(new Set(["old", "new"]));
	const [once, again] = filesOf(drawnOf("old", "old").setup.files, "single");
	const idsOf = (file?: Of<"single">) => file?.items.map(({ id }) => id) ?? [];
	expect(again?.again).toBe(true);
	expect(idsOf(again)).not.toEqual(idsOf(once));
	expect(idsOf(again).sort()).toEqual(idsOf(once).sort());
});
