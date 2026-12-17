// Grading v2, phase 1, through the verbs: the bench runs a rubric's script on every pair it draws, and a gate the winner
// is clearly worse on leaves no verdict; `--checks-only` runs the scripts alone.
import { afterEach, expect, test } from "bun:test";
import { EXIT, type VerbRequest } from "@graph-bench/contracts";
import { experimentVerb } from "../experiment";
import { comparedBench, holds, judged, RUBRIC } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
const SHORT = {
	name: "short",
	passes_when: "at most 3 words",
	by: "script",
	script: "words -3",
};
async function made(gate: boolean) {
	const all = await comparedBench(6, {
		n: "2",
		good: [...RUBRIC, { ...SHORT, ...(gate ? { gate: true } : {}) }],
	});
	benches.push(all.bench);
	// "much shorter answer N": 4 words, over the gate; the original's "original answer N", 3
	await all.send("much shorter", "2");
	return all;
}

test("the winner clearly worse on a script gate: inconclusive, the gate and the pass rates said", async () => {
	const { bench } = await made(true);
	const asked = await bench.compare(["v:c0x-2"], { pairs: "2" });
	judged(asked, holds("shorter"));
	const read = await bench.compare(["v:c0x-2"], { pairs: "2" });
	expect(read.exit).toBe(EXIT.done);
	const shown = await bench.show("compare:1");
	expect(shown.text).toContain(
		"inconclusive because the winner is worse on a gate",
	);
	expect(shown.text).toMatch(/gates: short worse for /);
	expect(shown.text).toContain("scripts: short 0/12 vs 12/12");
	const [setup] = bench.context.records.comparisons
		.of(1)
		.map((each) => each.setup);
	expect(setup?.scripts).toEqual([
		{
			name: "short",
			script: "words -3",
			hash: "built-in",
			reads: "raw",
			gate: true,
		},
	]);
});

test("the same script with no gate: the verdict stands, the pass rates beside it", async () => {
	const { bench } = await made(false);
	judged(await bench.compare(["v:c0x-2"], { pairs: "2" }), holds("shorter"));
	await bench.compare(["v:c0x-2"], { pairs: "2" });
	const shown = await bench.show("compare:1");
	expect(shown.text).not.toContain("worse on a gate");
	expect(shown.text).toContain("scripts: short 0/12 vs 12/12");
});

test("--checks-only: the scripts on the samples a comparison would read, failing examples, nothing recorded", async () => {
	const { bench } = await made(true);
	const dry = await bench.compare(["v:c0x-2"], { "checks-only": true });
	expect(dry.exit).toBe(EXIT.done);
	expect(dry.text).toContain(
		"scripts only, rubric 1, in force, on 12 pairs of 6 cases",
	);
	expect(dry.text).toMatch(/short 0\/12 vs 12\/12 .*gate\).*worse for/);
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
	const rubric = JSON.stringify({
		judged: [{ name: "clear", asks: "Is it clear?" }],
		checks: [{ ...SHORT, gate: true }],
	});
	await verb([], { rubric: "r.json", why: "short" }, rubric);
	const dry = await bench.compare(["v:c0x-2"], { "checks-only": true });
	expect(dry.exit).toBe(EXIT.done);
	expect(dry.text).toContain(
		"on samples from before this experiment: 12 samples per side, the versions of exp:1",
	);
	expect(dry.text).toContain("rubric 1 of exp:2 (draft)");
	expect(dry.text).toMatch(/short 0\/12 vs 12\/12/);
	expect(dry.next).toEqual(["gbench show '@draft'"]);
});

test("--replies naming no reader and no file: refused with both paths tried", async () => {
	const { bench } = await made(false);
	const asked = await bench.compare(["v:c0x-2"], { replies: "nosuch" });
	expect(asked.exit).toBe(EXIT.refused);
	expect(asked.text).toMatch(
		/no reader .*readers[\\/]nosuch\.mjs, and no file .*nosuch/,
	);
});
