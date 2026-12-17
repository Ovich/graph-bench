// What the page shows, the agent gets from the CLI under the same names and in the same order: the experiment, a
// comparison's pane, a version, the baseline, the rubrics' history, calibration pairs being labelled.
import { afterEach, expect, test } from "bun:test";
import { Compare } from "../compare";
import { draw } from "../compare/calibration";
import { Experiment } from "../experiment";
import { comparedBench, holds, judged, RUBRIC } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

/** v1 "shorter" piloted, compared whole and kept by the human; v2 "kinder" sent, its comparison with its judges. */
async function walked(cases = 6) {
	const all = await comparedBench(cases);
	benches.push(all.bench);
	const { bench, send } = all;
	await send("shorter");
	judged(await bench.compare(["v1"], { pairs: "1" }), holds("shorter"));
	await bench.compare(["v1"], { pairs: "1" });
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	await bench.decide(["v1", "keep", "clear +2"], { agreed: "yes" });
	await send("kinder");
	await bench.compare(["v2"]);
	return all;
}

/** Each line that starts so is there, each after the one before. */
const inOrder = (text: string, starts: string[]) => {
	const lines = text.split("\n");
	let at = -1;
	for (const start of starts) {
		const next = lines.findIndex(
			(line, index) => index > at && line.startsWith(start),
		);
		expect([start, next >= 0]).toEqual([start, true]);
		at = next;
	}
};

test("show '@exp' as the page: counts, baseline, the comparisons and the versions a line each, rounds and rubrics behind a flag", async () => {
	const { bench } = await walked();
	const shown = await bench.show("@exp");
	inOrder(shown.text, [
		"exp:1  running  does it hold?",
		"2 versions on up to 6 cases each · 54 samples",
		"samples $",
		"comparisons: 1 compared · 1 pilot",
		'baseline v1 "shorter" · kept human (compare:2), unconfirmed',
		"comparisons, newest first:",
		"  compare:3  v2 vs v1  judging 0/3",
		"  compare:2  v1 vs original  better on clear 100 % (54–100), answers them 100 % (54–100)  6 cases  3 judges  kept human",
		"  compare:1  v1 vs original  pilot, better on clear",
		"versions, newest first:",
		"  v2  judging  0/18 judged",
		"  v1  vs original  3 judges  18/18 judged",
		"  original",
		"question: does it hold?",
		"rubrics: 1, rubric 1 in force: gbench show '@exp' --rubrics",
		"rounds: 18, decisions on them: 1: gbench show '@exp' --rounds",
		"the human's words:",
	]);
	expect(shown.text).not.toContain("  original v:c0x  round 1");
	const rounds = await bench.show("@exp", { rounds: true });
	expect(rounds.text).toContain("  original v:c0x  round 1");
	expect(rounds.text).toContain("decisions:\n");
});

test("show compare:N as the pane: evidence, decision and who, diff, how sure, then the pairs by case", async () => {
	const { bench } = await walked();
	const pane = (await bench.show("compare:2")).text;
	inOrder(pane, [
		'compare:2  v1 "shorter" vs the original',
		"better on clear 100 % (54–100), answers them 100 % (54–100)",
		"  clear         100 % (95 % CI 54–100)  6 W · 0 T · 0 L on 6 cases · pairwise",
		"comparison 2 of these two: before it compare:1",
		'decided: kept human, unconfirmed: "yes"; the agent\'s reason: "clear +2"',
		"diff, v1 against original:",
		"how sure: per criterion, win rate on cases with its 95 % CI",
		"  judges 3, blind",
		"pairs, 18 pairs on 6 cases, the worse first:",
	]);
	expect(pane).not.toContain("rubric 1  v1  original");
	expect(pane).toMatch(/\n {2}c\dx {2}6 W · 0 L · 0 T\n/);
	expect(pane).toMatch(
		/ {4}compare:2\/\d+ {2}\d of 3 {2}clear won, answers them won {2}v1 call \d+ v:c\dx-2\/t:\d( reused)? · original call \d+ v:c\dx\/t:\d/,
	);
});

test("show v1 as the page's version: head, compared, its diff against what it was compared with, its cases; one case's samples", async () => {
	const { bench } = await walked();
	const shown = await bench.show("v1");
	inOrder(shown.text, [
		'baseline v1 "shorter" · made from original · 6 cases · 18 samples',
		"the baseline: gbench show baseline",
		// v2-F5: the version that is better is the subject; v2-F10: short names
		"compared:",
		"  with v2: judging (compare:3)",
		"  with original: v1 better on clear 100 % (54–100), answers them 100 % (54–100) (compare:2)",
		"  with original: pilot (compare:1)",
		// v2-F6: the hint names only versions on record
		"diff against original, on c0x (--diff original|parent|v2 for another):",
		"  +shorter",
		"cases, 6 cases; one case's samples: gbench show v1/<case>",
		"  c0x  v:c0x-2  3 answered",
	]);
	expect(shown.next[0]).toBe("gbench show v1/c0x");
	const v2 = await bench.show("v2", { diff: true });
	expect(v2.text).toContain("diff against v1, on c0x");
	// v2-F6: a version not on record is refused by its name, the ones there are listed
	const experiment = bench.context.records.experiments.get(1);
	if (!experiment) throw new Error("no experiment");
	const versions = Experiment.versions(bench.context as never, experiment);
	const v1 = [...versions.values()].find((each) => each.address === "v1");
	if (!v1) throw new Error("no v1");
	expect(
		Compare.version(bench.context as never, experiment, v1, "v7").text,
	).toBe("no v7: --diff takes original, parent, v2");
	expect((await bench.show("v1/c0x")).text).toMatch(
		/^v1 "shorter", case c0x: v:c0x-2\nv:c0x-2 {2}lab:c0x/,
	);
	expect((await bench.show("v1/rome")).text).toBe(
		"v1 has no case rome; its cases: c0x, c1x, c2x, c3x, c4x, c5x",
	);
});

test("show baseline: why, path, challengers, weakest", async () => {
	const { bench } = await walked();
	expect((await bench.show("baseline")).text).toBe(
		[
			'baseline v1 "shorter" · kept human (compare:2), unconfirmed',
			'"yes"',
			"why:",
			"  vs original  compare:2  better on clear 100 % (54–100), answers them 100 % (54–100)  kept human",
			"path: original → v1",
			"challengers:",
			"  v2  compare:3  judging 0/3",
		].join("\n"),
	);
});

test("show '@exp' --rubrics: each rubric, whose and why, its words, what it judged; no rubric set against another", async () => {
	const { bench } = await walked();
	await bench.experimentVerb(
		{ rubric: "r.json", agreed: "dates too" },
		JSON.stringify({
			good: [RUBRIC[0], { name: "dates", asks: "Is every date right?" }],
		}),
	);
	const text = (await bench.show("@exp", { rubrics: true })).text;
	inOrder(text, [
		"rubric 1 · ",
		"  clear: Is it understood on one reading?",
		"  judged: compare:1, compare:2, compare:3",
		"rubric 2, in force · ",
		"  dates: Is every date right?",
	]);
	expect(text).not.toMatch(/added dates|dropped answers them/);
	expect(text).toContain('· asked by the human · the human: "dates too"');
});

test("calibration pairs being labelled: named in show '@exp' and in the brief, as the page has it", async () => {
	const { bench } = await walked(8);
	const context = bench.context as never;
	const experiment = bench.context.records.experiments.current();
	const rubric = experiment ? Experiment.rubrics(experiment).at(-1) : undefined;
	if (!rubric) throw new Error("no rubric");
	const set = draw(context, rubric);
	if ("refused" in set) throw new Error(set.refused);
	const named = `human needed: labelling ${set.pairs.length} pairs on the Calibration page`;
	expect((await bench.show("@exp")).text).toContain(named);
	expect(Experiment.briefLine(context)).toContain(named);
});
