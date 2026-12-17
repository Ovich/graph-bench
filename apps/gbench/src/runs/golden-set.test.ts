// The golden set through the verbs (golden-set): samples with known grades stored and listed for the chat, the person's
// ok recorded, then graded blind by fresh judges shaped as real samples; per criterion, matched and within one, the
// misses with their whys. A sample that is a rubric example is never scored.

import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { calibrateVerb, goldenVerb } from "../compare";
import { calibrationSummaryOf } from "../compare/calibration";
import { humanWaitsOf } from "../experiment/experiment-waits";
import { comparedBench, RUBRIC } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

const ANCHORS = {
	"1": "one story split over three lines or more",
	"2": "one story over two lines",
	"3": "a line carries two stories",
	"4": "one line could stand more alone",
	"5": "one story a line, each whole",
};
const EXAMPLE = "Ran the front desk, and the overbooking, and the rebooking.";
const ONE_STORY = (examples?: unknown) => ({
	name: "one story",
	asks: "Is each story told in one line?",
	grader: "single",
	scale: ANCHORS,
	...(examples ? { examples } : {}),
});

const SAMPLES = [
	{
		id: "split3",
		title: "Three-way split",
		text: "Proposed the fix to a 40-guest overbooking.\nBriefed the tour leader.\nThe group rebooked.",
		expect: { "one story": 1 },
		why: "one story over three lines",
	},
	{
		id: "split2",
		title: "Two-way split",
		text: "Resolved a 40-guest overbooking by briefing the tour leader.\nThe group rebooked.",
		expect: { "one story": 2 },
		why: "one story over two lines",
	},
	{
		id: "merged",
		title: "Merged",
		text: "Resolved a 40-guest overbooking: briefed the tour leader; the group rebooked.",
		expect: { "one story": 5 },
		why: "one story, one line",
	},
	{
		id: "two-wins",
		title: "Same project, two achievements",
		heading: "Experience: Front desk lead, Montreux",
		text: "Migrated the property system to Opera Cloud in 2022.\nCut check-in from 6 to 4 minutes.",
		expect: { "one story": 5 },
		why: "two stories, each whole on its line",
	},
];

async function made(examples?: unknown) {
	const { bench } = await comparedBench(4, {
		n: "1",
		good: [...RUBRIC, ONE_STORY(examples)],
	});
	benches.push(bench);
	const call = (
		verb: "golden" | "calibrate",
		flags: Record<string, string | boolean> = {},
		args: string[] = [],
		inputText?: string,
	) =>
		(verb === "golden" ? goldenVerb : calibrateVerb)(
			bench.context as never,
			{
				verb,
				args,
				flags,
				folder: ".",
				...(inputText !== undefined ? { inputText } : {}),
			} as VerbRequest,
		);
	return { bench, call };
}

/** The judges' files an answer names. */
const filesOf = (answer: VerbAnswer): string[] =>
	answer.text
		.split("\n")
		.flatMap((line) => /Read (.*\.txt), whole/.exec(line)?.[1] ?? []);

/** A judge at work on a golden file: each reply graded by `gradeOf` on its words, why first. */
function graded(path: string, gradeOf: (reply: string) => number) {
	const text = readFileSync(path, "utf8");
	const answers = /and nothing else, to\n(.*)\n/.exec(text)?.[1] ?? "";
	const replies = [
		...text.matchAll(/^(r-[0-9a-f]{8})\n((?: {4}.*\n?)+)/gm),
	].map(([, id = "", body = ""]) => ({
		id,
		reply: body.replace(/^ {4}/gm, "").trim(),
	}));
	writeFileSync(
		answers,
		replies
			.map(({ id, reply }) =>
				JSON.stringify({
					reply: id,
					flags: [],
					why: `graded on ${reply.slice(0, 12)}`,
					grade: gradeOf(reply),
				}),
			)
			.join("\n"),
	);
}

const expectedOf = (reply: string) =>
	SAMPLES.find((each) => each.text.trim() === reply.trim())?.expect[
		"one story"
	] ?? 0;

test("golden: stored and listed for the chat, the person's ok asked, then graded blind; matched and within one per criterion", async () => {
	const { bench, call } = await made();
	const stored = await call(
		"golden",
		{ why: "the split rule, by hand" },
		[],
		JSON.stringify(SAMPLES),
	);
	expect(stored.exit).toBe(EXIT.waitingOnHuman);
	expect(stored.text).toContain("1. Three-way split, expected one story 1");
	expect(stored.text).toContain("why: one story over three lines");
	expect(stored.next).toContain("gbench golden --ok '<their words>'");
	const experiment = bench.context.records.experiments.current();
	if (!experiment) throw new Error("no experiment");
	expect(humanWaitsOf(bench.context as never, experiment)).toContain(
		"4 golden samples wait for the person's ok",
	);
	// not graded before the ok
	expect((await call("calibrate", { golden: true })).exit).toBe(
		EXIT.waitingOnHuman,
	);
	const ok = await call("golden", { ok: "ok, these are right" });
	expect(ok.exit).toBe(EXIT.done);
	expect(ok.next).toEqual(["gbench calibrate --golden"]);
	expect(humanWaitsOf(bench.context as never, experiment)).toEqual([]);
	const started = await call("calibrate", { golden: true });
	expect(started.exit).toBe(EXIT.stillRunning);
	const files = filesOf(started);
	expect(files).toHaveLength(3);
	for (const path of files) {
		const file = readFileSync(path, "utf8");
		// shaped as a real single grader's file: blind, the case's heading as a message, nothing golden
		expect(file).toStartWith(
			"You grade replies of a model on one criterion, blind",
		);
		expect(file).toContain("Experience: Front desk lead, Montreux");
		expect(file).not.toMatch(/golden|expected|split3|Three-way/i);
		expect(path).not.toMatch(/golden/i);
	}
	// still out: the same line reads again
	expect((await call("calibrate", { golden: true })).exit).toBe(
		EXIT.stillRunning,
	);
	// two judges grade as expected; the third gives the two-way split a 4
	files.forEach((path, at) => {
		graded(path, (reply) =>
			at === 2 && reply.startsWith("Resolved a 40-guest overbooking by")
				? 4
				: expectedOf(reply),
		);
	});
	const read = await call("calibrate", { golden: true });
	expect(read.exit).toBe(EXIT.done);
	expect(read.text).toContain(
		"one story  matched 11 of 12 · within one 11 of 12 · 4 samples · 1 split",
	);
	expect(read.next).toEqual(["gbench calibrate --golden --misses 'one story'"]);
	const misses = await call("calibrate", {
		golden: true,
		misses: "one story",
	});
	expect(misses.text).toContain("Two-way split · expected 2 · judges ");
	expect(misses.text).toMatch(/judges (2 · 2 · 4|2 · 4 · 2|4 · 2 · 2)/);
	expect(misses.text).toContain("judge: graded on");
	expect(
		calibrationSummaryOf(bench.context as never, experiment)?.golden?.[
			"one story"
		],
	).toMatchObject({ n: 12, matched: 11, withinOne: 11, samples: 4, split: 1 });
	// a changed sample asks for the ok again, and its figures are no longer shown
	await call(
		"golden",
		{ why: "a fifth" },
		[],
		JSON.stringify([{ ...SAMPLES[2], id: "merged-2" }]),
	);
	expect(
		calibrationSummaryOf(bench.context as never, experiment)?.golden,
	).toBeUndefined();
});

test("golden: a sample that is a rubric example is refused, never scored; the rubric's examples reach its judges", async () => {
	const { call } = await made([
		{ text: EXAMPLE, grade: 3, why: "three stories in one line" },
	]);
	await call(
		"golden",
		{ why: "with an example among them" },
		[],
		JSON.stringify([
			...SAMPLES,
			{
				id: "the-example",
				text: EXAMPLE,
				expect: { "one story": 3 },
				why: "the rubric's own example",
			},
		]),
	);
	await call("golden", { ok: "ok" });
	const refusedAnswer = await call("calibrate", { golden: true });
	expect(refusedAnswer.exit).toBe(EXIT.refused);
	expect(refusedAnswer.text).toContain(
		"the-example is an example of one story",
	);
	await call("golden", { drop: "the-example", why: "it is an example" });
	await call("golden", { ok: "ok, without it" });
	const started = await call("calibrate", { golden: true });
	const [file] = filesOf(started);
	expect(file && existsSync(file)).toBe(true);
	const told = readFileSync(file as string, "utf8");
	expect(told).toContain("examples:");
	expect(told).toContain("graded 3: three stories in one line");
});

test("golden: a wrong samples file is refused naming the sample and the field", async () => {
	const { call } = await made();
	const refusedOf = async (samples: unknown) =>
		(await call("golden", { why: "x" }, [], JSON.stringify(samples))).text;
	expect(
		await refusedOf([{ id: "a", text: "t", expect: {}, why: "w" }]),
	).toContain("sample a: expect");
	expect(
		await refusedOf([{ id: "a", text: "t", expect: { clear: 11 }, why: "w" }]),
	).toContain("sample a: expect.clear: a whole grade, 1 to 10");
	expect(
		await refusedOf([{ id: "a", text: "t", expect: { clear: 3 } }]),
	).toContain("sample a: why");
});
