// The human's correction of the judges drives the rubric: the disagreements the agent reads,
// the warning under 2/3, the re-judging by a revised rubric, and that no judge ever reads their words.
import { afterEach, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import type {
	CalibrationAct,
	CalibrationPairs,
	Comparison,
	Disagreements,
} from "@graph-bench/contracts";
import { calibratedResponse } from "../instance/read-api";
import {
	comparedBench,
	filesOf,
	holds,
	judged,
	judgeFileRead,
	lineOf,
	RUBRIC,
	type Rule,
} from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

const WHY = "the shorter one drops the date";

/** v1 "shorter" against the original on 14 cases, judged by `rule`; the human corrects compare:1. */
async function made(rule: Rule = holds("shorter")) {
	const { bench, send } = await comparedBench(14);
	benches.push(bench);
	await send("shorter");
	judged(await bench.compare(["v1"]), rule);
	await bench.compare(["v1"]);
	const act = async (act: CalibrationAct) =>
		(
			await calibratedResponse(
				bench.context as never,
				"1",
				new Request("http://x", { method: "POST", body: JSON.stringify(act) }),
			)
		).json();
	/** They take v1 on the first `agree` pairs, the original on the rest. */
	const corrected = async (agree: number) => {
		const { pairs } = (await act({ act: "start", opened: [] })) as CalibrationPairs;
		for (const [at, { id, replies }] of pairs.entries()) {
			const isFirst = replies[0].text.includes("shorter") === at < agree;
			await act({ act: "pick", id, better: isFirst ? "1" : "2", why: at < agree ? "" : WHY });
		}
		await act({ act: "finish" });
		return pairs;
	};
	return { bench, act, corrected, records: bench.context.records };
}

test("under 2/3 agreement: the verdict says the judges are not trusted, next reads the disagreements and proposes a revision", async () => {
	const { bench, corrected } = await made();
	await corrected(11);
	const said = await bench.show("compare:1");
	expect(said.text).toMatch(/^improved  .*judges not trusted on this rubric yet/m);
	expect(said.text).toContain(
		"judges agree with the human on 11/18 decided pairs: under 2/3, revise the rubric before a keep rests on it",
	);
	expect((said.data as Comparison).corrected).toEqual({ n: 1, agreement: { count: 11, of: 18 }, ties: 0, differ: 7, untrusted: true });
	expect(said.next.slice(0, 2)).toEqual([
		"gbench show compare:1 --disagreements",
		"gbench experiment --rubric '<file>' --why '<why>'",
	]);
	// the picks still count as the human's vote on a keep
	const keep = await bench.decide(["v1", "keep", "they chose it"], { on: "human" });
	expect(keep.text).toContain("rests on the human's own picks of compare:1");
});

test("--disagreements: only the pairs picked otherwise, whole, both picks and whys, the grades; then where the judge fails", async () => {
	const { bench, corrected } = await made();
	expect((await bench.show("compare:1", { disagreements: true })).exit).not.toBe(0);
	await corrected(14);
	const shown = await bench.show("compare:1", { disagreements: true });
	const data = shown.data as Disagreements;
	expect(data.pairs).toHaveLength(4);
	expect(data.corrected).toMatchObject({ agreement: { count: 14, of: 18 }, differ: 4 });
	expect(data.corrected).not.toHaveProperty("untrusted");
	expect(data.first.of).toBe(4);
	expect(data.criteria).toEqual(RUBRIC.map(({ name }) => ({ name, count: 4, of: 4 })));
	const [pair] = data.pairs;
	expect(pair).toMatchObject({ human: { result: "lost", why: WHY }, judge: { result: "won" } });
	expect(pair?.judge.why).toMatch(/^by the rule: [12]$/);
	const lines = shown.text.split("\n");
	expect(lines[0]).toBe("compare:1  rubric 1: 4 pairs picked otherwise · judges agree on 14/18 decided pairs");
	expect(lines[1]).toMatch(/^where the judge fails: .*clear graded against the human's pick 4\/4/);
	expect(shown.text).toContain(`human: ${WHY}`);
	expect(shown.text).toContain(pair?.a.text ?? "-");
	expect(shown.text).toContain(pair?.b.text ?? "-");
	expect(shown.text).toMatch(/v1 "shorter"( {2}shown first)? {2}\d+ words {2}\{"clear":8/);
	expect(shown.next).toEqual(["gbench experiment --rubric '<file>' --why '<why>'"]);
	// the comparison itself: above 2/3, no warning
	expect((await bench.show("compare:1")).text).not.toContain("not trusted");
});

test("a revised rubric: --again on the same pairs, agreement under the old rubric beside the new; no judge file holds their words", async () => {
	const { bench, corrected, records } = await made();
	await corrected(8);
	const revised = [
		...RUBRIC.slice(0, 1), { name: "dates", asks: "Is every date right?" }];
	await bench.experimentVerb({ rubric: "r.json", agreed: "dates matter" }, JSON.stringify({ good: revised }));
	expect((await bench.show("compare:1")).next).toEqual(["gbench compare v1 original --again"]);
	expect((await bench.show("compare:1", { disagreements: true })).next).toEqual(["gbench compare v1 original --again"]);
	const again = await bench.compare(["v1", "original"], { again: true });
	const files = filesOf(again);
	// judges who grade by the revised criteria
	for (const path of files) {
		const { picks, pairs } = judgeFileRead(path);
		writeFileSync(picks, pairs.map((pair) => lineOf(pair, holds("original"), revised)).join("\n"));
	}
	const said = await bench.compare(["v1", "original"], { again: true });
	expect((said.data as Comparison).corrected).toMatchObject({
		n: 1,
		agreement: { count: 10, of: 18 },
		before: { n: 1, rubric: 1, agreement: { count: 8, of: 18 } },
	});
	expect(said.text).toContain(
		"judges agree with the human on 10/18 decided pairs under rubric 2, 8/18 under rubric 1 (compare:1), by the picks of compare:1",
	);
	for (const path of [...(records.comparisons.get(1)?.setup.files ?? []), ...files]) {
		const file = readFileSync(path, "utf8");
		expect(file).not.toContain(WHY);
		expect(file).not.toMatch(/calibrat|correction|human/i);
	}
});
