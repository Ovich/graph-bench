// What a judge could lean on is left to chance: the side each version is shown on, pair by pair and reversed in the second
// file, the order a single grader reads outputs in; and few of them a file.

import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	missingText,
	type RubricCriterion,
	type StoreLine,
} from "@graph-bench/contracts";
import { selfCommand } from "../lib/self-command";
import type { JudgeFileRecord, SampleRecord } from "../records";
import { drawComparison } from "./comparison-draw";
import { handedOutAsOf } from "./hand-outs";
import { comparisonState } from "./reading/comparison-state";
import { answersNameOf } from "./reading/judges-answers";
import { storeViewOf } from "./reading/store-view";
import { verdictsOf } from "./reading/verdicts";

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

/** What every draw is given beside its samples. */
const ASKED = {
	experiment: 1,
	isConfirming: false,
	a: "old",
	b: "new",
	bar: { confidence: 0.95, tried: 1, rubric: 1 },
	threads: Object.fromEntries(
		Array.from({ length: 12 }, (_, at) => [`c${at}`, `t${at}`]),
	),
	folder: "judge",
	scripts: { recordsFolder: "none", self: [] },
};
const criteria: RubricCriterion[] = [
	{
		name: "tone",
		asks: "Which reads warmer?",
		grader: "pairwise",
		nodes: ["reply"],
	},
	{ name: "facts", asks: "Is it true?", grader: "single", nodes: ["reply"] },
];

const drawnOf = (a: string, b: string) =>
	drawComparison({
		...ASKED,
		a,
		b,
		criteria,
		samples: { a: samplesOf(a), b: samplesOf(b) },
	});

type Of<G> = Extract<JudgeFileRecord, { grader: G }>;
const filesOf = <G extends "pairwise" | "single">(
	files: JudgeFileRecord[],
	grader: G,
) => files.filter((file): file is Of<G> => file.grader === grader);

test("pairwise: at most 20 pairs a file, each pair's side by lot and turned round in the second file", () => {
	const { setup, texts } = drawnOf("old", "new");
	const files = filesOf(setup.files, "pairwise");
	expect(files.map((file) => file.items.length)).toEqual([20, 20, 16, 16]);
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

test("single: at most 30 outputs a file, whichever version's first; a self-check's second reading in another order", () => {
	const files = filesOf(drawnOf("old", "new").setup.files, "single");
	expect(files.map((file) => file.items.length)).toEqual([30, 30, 12]);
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
	// a case's third has none beside it: read once (runs-cases-waves#D29)
	const beside = once?.items.filter(({ samples: [id] }) => !id?.endsWith("/2"));
	expect(idsOf(again).sort()).toEqual(beside?.map(({ id }) => id).sort() ?? []);
});

test("a failed sample is the worst there is on every criterion, no judge asked: its pair lost, the lowest grade, the check failed", () => {
	const crashed = (samples: SampleRecord[], ...at: number[]) =>
		samples.map((sample, index) =>
			at.includes(index)
				? { ...sample, nodes: [], failed: "TypeError: no draft" }
				: sample,
		);
	const { setup, judgements, texts } = drawComparison({
		...ASKED,
		criteria: [
			...criteria,
			{
				name: "short",
				asks: "Short?",
				grader: "programmatic",
				nodes: ["reply"],
				check: "words -9",
			},
		],
		// the new one fails on two samples, both on a third
		samples: {
			a: crashed(samplesOf("old"), 5),
			b: crashed(samplesOf("new"), 0, 4, 5),
		},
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
		...ASKED,
		criteria,
		samples: {
			a: samplesOf("old"),
			b: samplesOf("new").map((each) => ({ ...each, failed: "boom" })),
		},
	});
	expect(verdictsOf(all.setup, all.judgements)[0]).toMatchObject({
		standing: "worse",
		winRate: { value: 0 },
	});
});

test("a version that gives nothing on some cases where the original answered counts as failed there: the reader leaves it out, a check breaks on it", () => {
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
		nodes: ["reply"],
		check: "shape",
		guardrail: true,
	};
	// cases c0 to c2 (samples 0 to 8): nothing of the new one; c3: nothing of either; c4: nothing of the old one alone
	const draw = (reader?: string) =>
		drawComparison({
			...ASKED,
			criteria: [
				...criteria.map((each) => (reader ? { ...each, reader } : each)),
				shape,
			],
			samples: {
				a: given("old", (at) =>
					at >= 9 && at < 15 ? {} : { lines: `old ${at}` },
				),
				b: given("new", (at) => (at < 12 ? {} : { lines: `new ${at}` })),
			},
			scripts: { recordsFolder: home, self: selfCommand() },
		});
	{
		const { setup, judgements } = draw("lines");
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
			expect.stringMatching(/^shape throws: TypeError.*\(6 replays\)$/),
		]);
		const { missing, failures } = comparisonState(
			{
				comparisons: { judgements: () => [], of: () => [] },
				meta: { get: () => undefined },
				experiments: { get: () => undefined },
				versions: { get: () => undefined },
				samples: { headsNamed: () => [] },
			} as never,
			{ n: 1, at: "", setup },
		);
		expect(missing?.map(missingText)).toEqual([
			"tone: 2 of 12 cases not tried, neither side usable",
			"facts: 2 of 12 cases not tried, neither side usable",
			"shape: 2 of 12 cases not tried, neither side usable",
		]);
		expect(failures).toMatchObject([{ version: "new", failed: 9, of: 36 }]);
	}
});

/** The samples with what each gave in place of its output. */
const givenBy = (version: string, of: (at: number) => unknown) =>
	samplesOf(version).map((sample, at) => ({
		...sample,
		nodes: [{ node: "reply", output: of(at) }],
	}));
const shortCheck: RubricCriterion = {
	name: "short",
	asks: "Short?",
	grader: "programmatic",
	nodes: ["reply"],
	check: "words 1-9",
};

test("an empty output is judged as it is, on either side, by a check as by a judge; empty on both, the pair is out", () => {
	const { setup, judgements, texts } = drawComparison({
		...ASKED,
		criteria: [...criteria, shortCheck],
		// nothing of the original on its first sample, of the version on its second, of either on the third
		samples: {
			a: givenBy("old", (at) => (at === 0 || at === 2 ? "" : `old ${at}`)),
			b: givenBy("new", (at) => (at === 1 || at === 2 ? "" : `new ${at}`)),
		},
	});
	expect(setup.failed).toBeUndefined();
	expect(judgements.filter(({ from }) => from !== "checks")).toEqual([]);
	const asked = filesOf(setup.files, "pairwise").flatMap((file) =>
		file.items.map(({ pair }) => pair),
	);
	expect(asked).toContain("p1");
	expect(asked).toContain("p2");
	expect(asked).not.toContain("p3");
	expect([...texts.values()].join()).toContain("(empty)");
	const marked = (id: string) =>
		judgements.find(({ from, item }) => from === "checks" && item === id);
	expect(marked("exp:1/c0/old/0")).toMatchObject({
		value: 0,
		why: "0 words, 1-9 asked",
	});
	expect(marked("exp:1/c0/new/1")).toMatchObject({ value: 0 });
	expect(marked("exp:1/c0/new/0")).toMatchObject({ value: 1 });
	expect(marked("exp:1/c0/new/2")).toBeUndefined();
	expect(new Set(setup.leftOut.map(({ sample }) => sample))).toEqual(
		new Set(["exp:1/c0/old/2", "exp:1/c0/new/2"]),
	);
});

test("each criterion's judges see what its own reader gives, and nothing of the rest", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-parts-"));
	mkdirSync(join(home, "readers"));
	for (const part of ["title", "body"])
		writeFileSync(
			join(home, "readers", `${part}.mjs`),
			`export default ({ nodes }) => nodes[0].output.${part};`,
		);
	const [tone, facts] = criteria as [RubricCriterion, RubricCriterion];
	const { setup, texts } = drawComparison({
		...ASKED,
		criteria: [
			{ ...tone, reader: "title" },
			{ ...facts, reader: "body" },
		],
		samples: {
			a: givenBy("old", (at) => ({ title: `TITLE ${at}`, body: `BODY ${at}` })),
			b: givenBy("new", (at) => ({
				title: `TITLE n${at}`,
				body: `BODY n${at}`,
			})),
		},
		scripts: { recordsFolder: home, self: selfCommand() },
	});
	for (const { path, reading } of setup.files) {
		const text = texts.get(path);
		expect(text).toContain(reading === "tone" ? "TITLE" : "BODY");
		expect(text).not.toContain(reading === "tone" ? "BODY" : "TITLE");
	}
	expect(new Set(setup.files.map(({ reading }) => reading)).size).toBe(2);
});

test("a reader or a check that finds nothing in any output of one side, though they hold something, gives no verdict", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-silent-"));
	mkdirSync(join(home, "readers"));
	mkdirSync(join(home, "checks"));
	writeFileSync(
		join(home, "readers", "lines.mjs"),
		"export default ({ nodes }) => nodes[0].output.lines ?? '';",
	);
	writeFileSync(
		join(home, "checks", "shape.mjs"),
		"export const nodes = ['reply']; export default ({ nodes }) => nodes[0].output.lines ? { pass: true } : null;",
	);
	const draw = (of: (at: number) => unknown) => {
		const { setup, judgements } = drawComparison({
			...ASKED,
			criteria: [
				...criteria.map((each) => ({ ...each, reader: "lines" })),
				{ ...shortCheck, name: "shape", check: "shape" },
			],
			samples: {
				a: givenBy("old", (at) => ({ lines: `old ${at}` })),
				b: givenBy("new", of),
			},
			scripts: { recordsFolder: home, self: selfCommand() },
		});
		return { setup, judgements, verdicts: verdictsOf(setup, judgements) };
	};
	// a new shape neither reads
	const renamed = draw((at) => ({ sentences: `new ${at}` }));
	expect(renamed.judgements).toEqual([]);
	expect(renamed.setup.files).toEqual([]);
	for (const verdict of renamed.verdicts)
		expect(verdict).toMatchObject({
			standing: "nothing to read",
			n: 0,
			noVerdict: expect.stringMatching(
				/^the (reader lines|check shape) finds nothing in any output of new, though they hold something/,
			),
		});
	// it reads one of them: what it finds nothing in is that output's own doing
	const once = draw((at) => (at ? { sentences: `new ${at}` } : { lines: "a" }));
	expect(once.setup.silent).toBeUndefined();
	// nothing there at all: judged as it is
	const empty = draw(() => ({}));
	expect(empty.setup.silent).toBeUndefined();
	expect(filesOf(empty.setup.files, "pairwise").length).toBeGreaterThan(0);
});

/** Each reply of a judge file as its judge reads it: its id, then its lines, label and text, in their order. */
function shownRepliesOf(text: string): Map<string, [string, string][]> {
	const replies = new Map<string, [string, string][]>();
	let lines: [string, string][] = [];
	for (const line of text.split("\n")) {
		if (/^[pr]-[0-9a-f]{8}$/.test(line)) {
			lines = [];
			replies.set(line, lines);
		} else if (/^ {2}\S.*:$/.test(line)) lines.push([line.slice(2, -1), ""]);
		else if (line.startsWith("    ") && lines.length) {
			const last = lines[lines.length - 1] as [string, string];
			last[1] = last[1] ? `${last[1]}\n${line.slice(4)}` : line.slice(4);
		}
	}
	return replies;
}

test("T143: an item's hand-out hashes the very lines its file shows, pairwise, single and with a store read", () => {
	const read = {
		type: "store",
		entry: "e1",
		node: "reply",
		step: 1,
		seq: 1,
		op: "get",
		namespace: ["cv"],
		key: "u1",
		result: { namespace: ["cv"], key: "u1", value: { text: "Rust" } },
	} as StoreLine;
	const store = storeViewOf(
		{
			namespaces: [["cv"]],
			items: [{ namespace: ["cv"], key: "u1", value: { text: "Rust" } }],
		},
		[read],
	);
	for (const withStore of [false, true]) {
		const samples = (version: string) =>
			samplesOf(version).map((sample) =>
				withStore ? { ...sample, store } : sample,
			);
		const { setup, texts } = drawComparison({
			...ASKED,
			criteria,
			samples: { a: samples("old"), b: samples("new") },
		});
		const caseOfPair = new Map(setup.pairs.map((pair) => [pair.id, pair.case]));
		let checked = 0;
		for (const file of setup.files) {
			const question = criteria.find((each) => each.name === file.reading);
			const shown = shownRepliesOf(texts.get(file.path) ?? "");
			if (!question) continue;
			for (const item of file.items) {
				const caseName =
					"pair" in item
						? caseOfPair.get(item.pair)
						: item.samples[0]?.split("/")[1];
				const lines = shown.get(item.id) ?? [];
				expect(lines.some(([label]) => label === "store read")).toBe(withStore);
				expect(item.handedOutAs).toBe(
					handedOutAsOf(
						question,
						caseName ?? "",
						lines,
						file.grader === "single" && file.again === true,
					),
				);
				checked++;
			}
		}
		expect(checked).toBe(72 + 72);
	}
});
