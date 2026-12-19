// What a judge could lean on is left to chance: the side each version is shown on, pair by pair and reversed in the second
// file, the order a single grader reads outputs in; and few of them a file.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { missingText, type RubricCriterion } from "@graph-bench/contracts";
import { selfCommand } from "../lib/self-command";
import type { JudgeFileRecord, SampleRecord } from "../records";
import { drawComparison } from "./comparison-draw";
import { comparisonState } from "./comparison-state";
import { answersNameOf } from "./judge-files";
import { verdictsOf } from "./verdicts";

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

test("a failed sample is the worst there is on every criterion, no judge asked: its pair lost, the lowest grade, the check failed", () => {
	const crashed = (samples: SampleRecord[], ...at: number[]) =>
		samples.map((sample, index) =>
			at.includes(index)
				? { ...sample, nodes: [], failed: "TypeError: no draft" }
				: sample,
		);
	const { setup, judgements, texts } = drawComparison({
		experiment: 1,
		set: "tuning",
		a: "old",
		b: "new",
		criteria: [
			...criteria,
			{
				name: "short",
				asks: "Short?",
				grader: "programmatic",
				nodes: "*",
				check: "words -9",
			},
		],
		isChecksOnly: false,
		folder: "judge",
		// the new one fails on two samples, both on a third
		samples: {
			a: crashed(samplesOf("old"), 5),
			b: crashed(samplesOf("new"), 0, 4, 5),
		},
		scripts: { recordsFolder: "none", self: [] },
	});
	expect(setup.failed).toHaveLength(4);
	const given = (reading: string) =>
		judgements
			.filter(
				(each) => each.reading === reading && each.why?.includes("no draft"),
			)
			.map((each) => [each.item, each.value]);
	expect(given("tone")).toEqual([
		["p1", 1],
		["p5", 1],
	]);
	expect(given("facts").map(([, value]) => value)).toEqual([1, 1]);
	expect(given("short").map(([, value]) => value)).toEqual([0, 0]);
	// neither side answered: the pair is out, and said
	expect(setup.leftOut.filter((each) => each.reading === "tone")).toHaveLength(
		2,
	);
	// the judges never see them; the other side of a failed pair is still graded
	expect([...texts.values()].join()).not.toContain("no draft");
	const graded = filesOf(setup.files, "single").flatMap((file) => file.items);
	expect(graded).toHaveLength(68);
	// every pair failed: lost, never "identical"
	const all = drawComparison({
		experiment: 1,
		set: "tuning",
		a: "old",
		b: "new",
		criteria,
		isChecksOnly: false,
		folder: "judge",
		samples: {
			a: samplesOf("old"),
			b: samplesOf("new").map((each) => ({ ...each, failed: "boom" })),
		},
		scripts: { recordsFolder: "none", self: [] },
	});
	expect(verdictsOf(all.setup, all.judgements)[0]).toMatchObject({
		standing: "worse",
		winRate: { value: 0 },
	});
});

test("a version that gives nothing where the original answered counts as failed, however: an empty output, the reader, a check that breaks on it", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-nothing-"));
	mkdirSync(join(home, "readers"));
	mkdirSync(join(home, "checks"));
	writeFileSync(
		join(home, "readers", "lines.mjs"),
		"export default ({ nodes }) => nodes[0].output.lines ?? { leftOut: 'no lines' };",
	);
	writeFileSync(
		join(home, "checks", "shape.mjs"),
		"export const nodes = ['reply']; export default ({ nodes }) => ({ pass: nodes[0].output.lines.length > 0 });",
	);
	const given = (version: string, of: (at: number) => unknown) =>
		samplesOf(version).map((sample, at) => ({
			...sample,
			nodes: [{ node: "reply", output: of(at) }],
		}));
	const shape: RubricCriterion = {
		name: "shape",
		asks: "Right?",
		grader: "programmatic",
		nodes: "*",
		check: "shape",
		guardrail: "*",
	};
	// cases c0 to c2 (samples 0 to 8): nothing of the new one; c3: nothing of either; c4: nothing of the old one alone
	const draw = (reader?: string) =>
		drawComparison({
			experiment: 1,
			set: "tuning",
			a: "old",
			b: "new",
			criteria: [...criteria, shape],
			isChecksOnly: false,
			folder: "judge",
			...(reader ? { reader } : {}),
			samples: {
				a: given("old", (at) =>
					at >= 9 && at < 15 ? {} : { lines: `old ${at}` },
				),
				b: given("new", (at) => (at < 12 ? {} : { lines: `new ${at}` })),
			},
			scripts: { recordsFolder: home, self: selfCommand() },
		});
	for (const reader of ["lines", undefined]) {
		const { setup, judgements } = draw(reader);
		// the judges found the new one better wherever they read both
		const answers = setup.files.flatMap((file) =>
			file.grader === "pairwise"
				? file.items.map(({ id }) => ({
						from: answersNameOf(file),
						item: id,
						reading: file.reading,
						value: 0,
					}))
				: file.items.map(({ id }) => ({
						from: answersNameOf(file),
						item: id,
						reading: file.reading,
						value: 4,
					})),
		);
		const verdicts = verdictsOf(setup, [...judgements, ...answers]);
		const [onTone, onFacts, onShape] = verdicts;
		// 12 cases: 3 lost, 7 won, 2 out
		expect([onTone?.n, onTone?.moved]).toEqual([10, { up: 7, down: 3 }]);
		expect(onFacts?.moved).toEqual({ up: 0, down: 3 });
		expect(onShape?.failsNow?.map((each) => each.case)).toEqual([
			"c0",
			"c1",
			"c2",
		]);
		expect(new Set(setup.failed?.map((each) => each.reading))).toEqual(
			new Set(["tone", "facts", "shape"]),
		);
		// it broke on the original too
		expect(setup.checksFailed).toEqual([
			expect.stringMatching(/^shape throws: TypeError.*\(6 samples\)$/),
		]);
		const { missing, failures } = comparisonState(
			{
				comparisons: { judgements: () => [], of: () => [] },
				experiments: { get: () => undefined },
				versions: { get: () => undefined },
				samples: { headsNamed: () => [] },
			} as never,
			{ n: 1, at: "", setup: { ...setup, threads: {} } },
		);
		expect(missing?.map(missingText)).toEqual([
			"tone: 2 of 12 cases missing, neither side usable",
			"facts: 2 of 12 cases missing, neither side usable",
			"shape: 2 of 12 cases missing, neither side usable",
		]);
		expect(failures).toMatchObject([{ version: "new", failed: 9, of: 36 }]);
	}
});
