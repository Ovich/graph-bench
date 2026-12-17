// What the page shows, the agent gets from the CLI under the same names and in the same order: the experiment, a
// comparison's pane, a version, the baseline, the rubrics' history, a calibration under way.
import { afterEach, expect, test } from "bun:test";
import type { CalibrationAct, CalibrationPairs } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { calibratedResponse } from "../instance/read-api";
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
		"comparisons: 1 improved · 1 pilot",
		'baseline v1 "shorter" · kept human (compare:2), unconfirmed',
		"comparisons, newest first:",
		"  compare:3  v2 vs v1  judging 0/3",
		"  compare:2  v1 vs original  improved  Δ +2.0  win rate 100 % (54–100)  18 pairs  3 judges  kept human",
		"  compare:1  v1 vs original  pilot, leans improved",
		"versions, newest first:",
		"  v2  judging  0/18 judged",
		"  v1  Δ +2.0 vs original  3 judges  18/18 judged",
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

test("show compare:N as the pane: verdict, decision and who, diff, both grades, how sure, then the pairs by case", async () => {
	const { bench } = await walked();
	const pane = (await bench.show("compare:2")).text;
	inOrder(pane, [
		'compare:2  v1 "shorter" vs the original',
		"improved  Δ +2.0 · 8.0 vs 6.0 of 10  18 W · 0 L · 0 T",
		"comparison 2 of these two: compare:1, pilot, leans improved",
		'decided: kept human, unconfirmed: "yes"; the agent\'s reason: "clear +2"',
		"diff, v1 against original:",
		"rubric 1        v1   original  Δ",
		"  clear         8.0  6.0       +2.0  99 % CI",
		"how sure: win rate 100 %, 95 % CI 54–100",
		"  judges 3, blind",
		"pairs, 18 pairs on 6 cases, the worse first:",
	]);
	expect(pane).toMatch(/\n {2}c\dx {2}3 W · 0 L · 0 T {2}\+2\.0\n/);
	expect(pane).toMatch(
		/ {4}compare:2\/\d+ {2}\d of 3 {2}won {2}8 vs 6 \(clear 8 vs 6, answers them 8 vs 6\) {2}v1 call \d+ v:c\dx-2\/t:\d( reused)? · original call \d+ v:c\dx\/t:\d/,
	);
});

test("show v1 as the page's version: head, compared, its diff against what it was compared with, its cases; one case's samples", async () => {
	const { bench } = await walked();
	const shown = await bench.show("v1");
	inOrder(shown.text, [
		'baseline v1 "shorter" · made from original · 6 cases · 18 samples',
		"the baseline: gbench show baseline",
		"compared: v2 judging (compare:3) · original +2.0 (compare:2) · original pilot (compare:1)",
		"diff against original, on c0x",
		"  +shorter",
		"cases, 6 cases; one case's samples: gbench show v1/<case>",
		"  c0x  v:c0x-2  3 answered",
	]);
	expect(shown.next[0]).toBe("gbench show v1/c0x");
	const v2 = await bench.show("v2", { diff: true });
	expect(v2.text).toContain("diff against v1, on c0x");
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
			"  vs original  compare:2  improved  Δ +2.0  kept human",
			"path: original → v1 +2.0",
			"challengers:",
			"  v2  compare:3  judging 0/3",
			"weakest: clear 8.0 of 10, rubric 1, in compare:2",
		].join("\n"),
	);
});

test("show '@exp' --rubrics: each rubric, whose and why, its words, what changed, what it judged", async () => {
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
		"  added dates · dropped answers them",
		"  dates: Is every date right?",
	]);
	expect(text).toContain('· asked by the human · the human: "dates too"');
});

test("a calibration under way: named in show '@exp', in the brief, and the human's pick beside the judge's", async () => {
	const { bench } = await walked(8);
	const context = bench.context as never;
	const judge = async (act: CalibrationAct) =>
		(
			await calibratedResponse(
				context,
				"2",
				new Request("http://x", { method: "POST", body: JSON.stringify(act) }),
			)
		).json();
	const { pairs } = (await judge({
		act: "start",
		opened: [],
	})) as CalibrationPairs;
	const shown = await bench.show("@exp");
	expect(shown.text).toContain(
		"human needed: correcting the judges on compare:2",
	);
	expect(Experiment.briefLine(context)).toContain(
		"human needed: correcting the judges on compare:2",
	);
	for (const { id } of pairs) await judge({ act: "pick", id, better: "2" });
	await judge({ act: "finish" });
	const texts = await Promise.all(
		Array.from({ length: 24 }, (_, at) => bench.show(`compare:2/${at + 1}`)),
	);
	expect(
		texts.some(({ text }) =>
			/: judge won · human lost, human differs/.test(text),
		),
	).toBe(true);
});
