// Stored rubrics of before (criterion-verdicts T5, M1): `by`, `own` and `gate` are rewritten once, at the records' open, to
// `grader` and `guardrail`. The fixture is cut from a live project's exp:24 and exp:25 (their rubrics' keys, the questions
// shortened), where the guardrails showed no tag.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Experiment } from "../experiment";
import { folderHash } from "../lib/folder-hash";
import { Records } from ".";

const asked = (name: string) => `${name}?`;
const EXP_24 = [
	{ name: "no BS", by: "judge", gate: true, own: true, brief: "flag claims" },
	{ name: "specific", by: "judge" },
	{ name: "plain", by: "judge" },
	{ name: "clear", by: "judge" },
	{ name: "fits the posting", by: "judge" },
	{ name: "fits its room", by: "script", script: "exp-room" },
	{ name: "no first person", by: "script", script: "no-first-person" },
	{
		name: "numbers grounded",
		by: "script",
		gate: true,
		script: "numbers-in-sources ignore (years?|ans)",
	},
];
const EXP_25 = [
	{ name: "no BS", by: "judge", gate: true, own: true },
	{ name: "fits the posting", by: "judge" },
	{ name: "plain", by: "judge" },
	{ name: "clear", by: "judge" },
	{ name: "short", by: "script", script: "words 2-12" },
	{ name: "no first person", by: "script", script: "no-first-person" },
];
const rubricOf = (checks: Record<string, unknown>[]) => [
	{
		good: "",
		checks: checks.map((check) => ({
			passesWhen: asked(String(check.name)),
			...check,
		})),
		at: "2026-12-16T10:00:00.000Z",
	},
];

test("exp:24 and exp:25 of before: each criterion named by its grader, the guardrails tagged, a comparison's too", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-graders-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const options = { home, clock: () => new Date("2026-12-17T10:00:00.000Z") };
	Records.open(folder, options).close();
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const before = new Database(path);
	for (const [id, checks] of [
		[24, EXP_24],
		[25, EXP_25],
	] as const)
		before.run(
			"INSERT INTO experiments (id, question, mandate, rubrics, state, opened, paused) VALUES (?, ?, '{}', ?, 'agreed', ?, 0)",
			[
				id,
				`exp ${id}`,
				JSON.stringify(rubricOf([...checks])),
				"2026-12-16T10:00:00.000Z",
			],
		);
	before.run(
		"INSERT INTO comparisons (id, experiment, a, b, at, setup) VALUES (1, 24, 'why:x', 'original', ?, ?)",
		[
			"2026-12-16T11:00:00.000Z",
			JSON.stringify({
				criteria: [
					{ name: "no BS", asks: "no BS?", gate: true, own: true },
					{ name: "clear", asks: "clear?" },
				],
			}),
		],
	);
	before.close();

	const records = Records.open(folder, options);
	const exp24 = records.experiments.get(24);
	expect(
		exp24?.rubrics[0]?.checks?.map(({ name, grader, guardrail }) => [
			name,
			grader,
			guardrail ?? false,
		]),
	).toEqual([
		["no BS", "single", true],
		["specific", "pairwise", false],
		["plain", "pairwise", false],
		["clear", "pairwise", false],
		["fits the posting", "pairwise", false],
		["fits its room", "script", false],
		["no first person", "script", false],
		["numbers grounded", "script", true],
	]);
	expect(JSON.stringify(exp24)).not.toMatch(/"by":|"own":|"gate":/);
	// read as the rubric table reads it: the guardrail tagged, the grader named
	const rubric = exp24 && Experiment.rubrics(exp24)[0];
	expect(rubric?.criteria[0]).toMatchObject({
		name: "no BS",
		grader: "single",
		guardrail: true,
		brief: "flag claims",
	});
	expect(
		rubric?.checks?.find(({ name }) => name === "numbers grounded"),
	).toMatchObject({ guardrail: true });
	const exp25 = records.experiments.get(25);
	expect(
		exp25?.rubrics[0]?.checks
			?.filter(({ guardrail }) => guardrail)
			.map(({ name, grader }) => [name, grader]),
	).toEqual([["no BS", "single"]]);
	expect(records.comparisons.get(1)?.setup.criteria).toEqual([
		{ name: "no BS", asks: "no BS?", guardrail: true, grader: "single" },
		{ name: "clear", asks: "clear?", grader: "pairwise" },
	]);
	records.close();
	// once: a second open finds nothing left to rewrite
	const again = Records.open(folder, options);
	expect(again.experiments.get(24)?.rubrics).toEqual(exp24?.rubrics);
	again.close();
});
