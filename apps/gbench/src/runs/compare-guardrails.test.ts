// Grading v2, phase 1, through the verbs: the bench runs a rubric's script on every pair it draws, and a guardrail the winner
// is clearly worse on leaves no verdict; `--checks-only` runs the scripts alone.

import { afterEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, type VerbRequest } from "@graph-bench/contracts";
import { experimentVerb } from "../experiment";
import { setupOf } from "../experiment/experiment-setup";
import { comparedBench, holds, judged, RUBRIC } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
const SHORT = {
	name: "short",
	passes_when: "at most 3 words",
	script: "words -3",
};
async function made(guardrail: boolean) {
	const all = await comparedBench(6, {
		n: "2",
		good: [...RUBRIC, { ...SHORT, by: "script", ...(guardrail ? { guardrail: true } : {}) }],
	});
	benches.push(all.bench);
	// "much shorter answer N": 4 words, over the guardrail; the original's "original answer N", 3
	await all.send("much shorter", "2");
	return all;
}

test("the winner clearly worse on a script guardrail: inconclusive, the guardrail and the pass rates said", async () => {
	const { bench } = await made(true);
	const asked = await bench.compare(["v:c0x-2"], { pairs: "2" });
	judged(asked, holds("shorter"));
	const read = await bench.compare(["v:c0x-2"], { pairs: "2" });
	expect(read.exit).toBe(EXIT.done);
	const shown = await bench.show("compare:1");
	expect(shown.text).toContain(
		"inconclusive because the winner is worse on a guardrail",
	);
	expect(shown.text).toMatch(/guardrails: short worse for /);
	expect(shown.text).toMatch(
		/scripts: short v1 .* 0\/12 · the original 12\/12/,
	);
	const [setup] = bench.context.records.comparisons
		.of(1)
		.map((each) => each.setup);
	expect(setup?.scripts).toEqual([
		{
			name: "short",
			script: "words -3",
			hash: "built-in",
			reads: "raw",
			guardrail: true,
		},
	]);
});

test("the same script with no guardrail: the verdict stands, the pass rates beside it", async () => {
	const { bench } = await made(false);
	judged(await bench.compare(["v:c0x-2"], { pairs: "2" }), holds("shorter"));
	await bench.compare(["v:c0x-2"], { pairs: "2" });
	const shown = await bench.show("compare:1");
	expect(shown.text).not.toContain("worse on a guardrail");
	expect(shown.text).toMatch(
		/scripts: short v1 .* 0\/12 · the original 12\/12/,
	);
});

test("--checks-only: the scripts on the samples a comparison would read, failing examples, nothing recorded", async () => {
	const { bench } = await made(true);
	const dry = await bench.compare(["v:c0x-2"], { "checks-only": true });
	expect(dry.exit).toBe(EXIT.done);
	expect(dry.text).toContain(
		"scripts only, rubric 1, in force, on 12 pairs of 6 cases",
	);
	expect(dry.text).toMatch(
		/short v1 0\/12 · original 12\/12 .*guardrail\) {2}guardrail breached \(v1 worse on 6 of 6 cases\)/,
	);
	expect(dry.text).toContain("no sources: scripts see none");
	expect(dry.text).toContain("4 words, -3 asked");
	expect(bench.context.records.comparisons.of(1)).toHaveLength(0);
});

test("--checks-only in a draft: the scripts read the samples its cases already hold, no yes first", async () => {
	const { bench } = await made(true);
	await bench.experimentVerb({ end: true });
	const verb = (
		args: string[],
		flags: Record<string, string | boolean>,
		inputText?: string,
	) =>
		experimentVerb(
			bench.context as unknown as Parameters<typeof experimentVerb>[0],
			{
				verb: "experiment",
				args,
				flags,
				folder: ".",
				...(inputText ? { inputText } : {}),
			} as VerbRequest,
		);
	const made2 = await verb(["Shorter?"], { cases: "tag:t", why: "the same" });
	expect(made2.text).toContain("warning: 6 cases, fewer than the 20 asked");
	expect(made2.text).toMatch(/scripts: .*checks, readers: .*readers/);
	await verb([], { ok: "these cases" });
	const rubric = JSON.stringify({
		judged: [{ name: "clear", asks: "Is it clear?" }],
		checks: [{ ...SHORT, guardrail: true }],
	});
	await verb([], { rubric: "r.json", why: "short" }, rubric);
	const dry = await bench.compare(["v:c0x-2"], { "checks-only": true });
	expect(dry.exit).toBe(EXIT.done);
	expect(dry.text).toContain(
		"on samples from before this experiment: 12 samples per side, the versions of exp:1",
	);
	expect(dry.text).toContain("rubric 1 of exp:2 (draft)");
	expect(dry.text).toMatch(/short v1 0\/12 · original 12\/12/);
	expect(dry.next).toEqual([
		"gbench show '@draft'",
		"gbench experiment --ok '<their words>'",
	]);
	// only the figures are kept, on the draft, for its rubric cards
	const draft = bench.context.records.experiments.get(2);
	expect(draft?.mandate.dryRun?.checks).toEqual([
		{
			name: "short",
			script: "words -3",
			isGuardrail: true,
			a: { count: 0, of: 12 },
			b: { count: 12, of: 12 },
			guardrail: "breached",
		},
	]);
	const card = () =>
		setupOf(
			bench.context as unknown as Parameters<typeof setupOf>[0],
			bench.context.records.experiments.get(2)!,
		).rubric?.checks.find((each) => each.name === "short");
	expect(card()?.dryRun?.guardrail).toBe("breached");
	// the check changed: its old figures no longer show on its card
	const changed = JSON.stringify({
		judged: [{ name: "clear", asks: "Is it clear?" }],
		checks: [{ ...SHORT, script: "words -5", guardrail: true }],
	});
	await verb([], { rubric: "r.json", why: "longer" }, changed);
	expect(card()?.script).toBe("words -5");
	expect(card()?.dryRun).toBeUndefined();
});

test("--replies naming no reader and no file: refused with both paths tried", async () => {
	const { bench } = await made(false);
	const asked = await bench.compare(["v:c0x-2"], { replies: "nosuch" });
	expect(asked.exit).toBe(EXIT.refused);
	expect(asked.text).toMatch(
		/no reader .*readers[\\/]nosuch\.mjs, and no file .*nosuch/,
	);
});

test("a rubric step set with a script: the free dry run comes before its ok; the sources kept are read with no flag", async () => {
	const { bench } = await made(true);
	await bench.experimentVerb({ end: true });
	const verb = (
		args: string[],
		flags: Record<string, string | boolean>,
		inputText?: string,
	) =>
		experimentVerb(
			bench.context as unknown as Parameters<typeof experimentVerb>[0],
			{
				verb: "experiment",
				args,
				flags,
				folder: ".",
				...(inputText ? { inputText } : {}),
			} as VerbRequest,
		);
	const sources = join(bench.context.records.project.recordsFolder, "src");
	mkdirSync(sources, { recursive: true });
	const opened = await verb(["Shorter?"], {
		cases: "tag:t",
		why: "the same",
		sources,
	});
	expect(opened.text).toContain(
		`sources from ${sources}: every compare reads them`,
	);
	await verb([], { ok: "these cases" });
	const rubric = JSON.stringify({
		judged: [{ name: "clear", asks: "Is it clear?" }],
		checks: [{ ...SHORT, guardrail: true }],
	});
	const complete = await verb([], { rubric: "r.json", why: "short" }, rubric);
	expect(complete.next[0]).toMatch(
		/^gbench compare .* original --checks-only$/,
	);
	expect(complete.next[1]).toContain("--ok");
	const dry = await bench.compare(["v:c0x-2"], { "checks-only": true });
	expect(dry.text).toContain(`sources ${sources}: as exp:2 keeps them`);
});

test("the first compare given --sources: the experiment keeps them, later compares need no flag", async () => {
	const { bench } = await made(false);
	const sources = join(bench.context.records.project.recordsFolder, "src");
	mkdirSync(sources, { recursive: true });
	for (const lab of bench.context.records.labs.tagged("t"))
		writeFileSync(join(sources, `${lab.name}.txt`), "facts");
	const asked = await bench.compare(["v:c0x-2"], { pairs: "2", sources });
	expect(asked.text).toContain(
		`exp:1 keeps sources ${sources}: later compares need no flag`,
	);
	expect(bench.context.records.experiments.get(1)?.mandate.given).toEqual({
		sources,
	});
	const dry = await bench.compare(["v:c0x-2"], { "checks-only": true });
	expect(dry.text).toContain(`sources ${sources}: as exp:1 keeps them`);
	expect(dry.text).not.toContain("no sources");
});
