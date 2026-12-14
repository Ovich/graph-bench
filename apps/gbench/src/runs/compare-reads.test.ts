// What the page reads of an experiment's comparisons, and that no read names a side before the judges are done.
import { afterEach, expect, test } from "bun:test";
import { Compare } from "../compare";
import { Experiment } from "../experiment";
import { comparedBench, holds, judged } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
const made = async (...args: Parameters<typeof comparedBench>) => {
	const all = await comparedBench(...args);
	benches.push(all.bench);
	return all;
};
const read = (bench: TagBench) => {
	const held = bench.context.records.experiments.get(1);
	if (!held) throw new Error("no experiment");
	return Compare.in(bench.context as never, held);
};
const stamp = (bench: TagBench) =>
	Experiment.detail(bench.context as never, "exp:1")?.comparisonsAt;

test("the experiment's one read: versions, the reference, comparisons with their numbers, decisions and what they rest on", async () => {
	const { bench, send } = await made(6, { n: "2" });
	expect(stamp(bench)).toBeUndefined();
	await send("shorter", "2");
	const stamps = [stamp(bench)];
	const next = () => stamps.push(stamp(bench));
	const look = await bench.compare(["v:c0x-2"], { pairs: "1" });
	next();
	const out = read(bench).comparisons[0];
	expect(out).toMatchObject({ kind: "look", judges: { count: 0, of: 1 } });
	expect(out?.numbers).toBeUndefined();
	const detail = Compare.detail(bench.context as never, 1);
	expect(detail).toMatchObject({
		experiment: "exp:1",
		names: { a: "shorter", b: "the original" },
		pairs: [],
		facts: {},
	});
	judged(look, holds("shorter"));
	await bench.compare(["v:c0x-2"], { pairs: "1" });
	next();
	await bench.decide(["v:c0x-2", "go-on", "promising"]);
	next();
	judged(await bench.compare(["v:c0x-2"]), holds("shorter"));
	next();
	await bench.compare(["v:c0x-2"]);
	next();
	await bench.decide(["v:c0x-2", "keep", "better"]);
	next();
	expect(read(bench).decisions.at(-1)).toMatchObject({
		kind: "keep",
		waits: true,
		basis: { on: "comparison", n: 2 },
		comparison: 2,
	});
	await bench.decide(["v:c0x-2", "keep"], { agreed: "yes, keep it" });
	next();
	// each of these changes what the read answers
	expect(new Set(stamps).size).toBe(stamps.length);
	const all = read(bench);
	expect(all.reference).toMatchObject({ version: "why:shorter", by: "keep" });
	expect(all.versions).toMatchObject([
		{
			key: "original",
			name: "the original",
			cases: 6,
			answers: 12,
			answersJudged: 12,
			judged: { on: "comparison", n: 2 },
		},
		{
			name: "shorter",
			from: "original",
			comparison: 2,
			judged: { on: "comparison", n: 2 },
		},
	]);
	expect(all.decisions).toMatchObject([
		{ kind: "go on", basis: { on: "comparison", n: 1, look: true } },
		{ kind: "keep", personWords: "yes, keep it" },
	]);
	expect(all.decisions[1]?.waits).toBeUndefined();
	expect(all.rubrics).toMatchObject([
		{ n: 1, criteria: [{ name: "clear" }, { name: "answers them" }] },
	]);
	// what is sent over HTTP is what is here: no number is lost on the way
	expect(JSON.parse(JSON.stringify(all))).toEqual(all);
});

test("a version no one judged says nothing; one decided before says who marked it, or that no other judge is on record", async () => {
	const { bench, send } = await made(6, { n: "1" });
	await send("shorter", "1");
	expect(read(bench).versions[1]?.judged).toBeUndefined();
	expect(read(bench).versions[1]?.answersJudged).toBe(0);
	const { verdicts, grades } = bench.context.records;
	verdicts.add({
		experiment: 1,
		variant: "c0x-2",
		kind: "next",
		what: "reads better",
		by: "agent",
		state: "held",
	});
	expect(read(bench).versions[1]?.judged).toEqual({
		on: "recorded",
		judged: "no other judge on record",
	});
	grades.add({
		target: { kind: "try", variant: "c1x-2", n: 1 },
		ok: true,
		why: "clear",
		by: "judge-3",
	});
	expect(read(bench).versions[1]?.judged).toEqual({
		on: "recorded",
		judged: "marked by judge-3, not through a blind file",
	});
	expect(read(bench).decisions[0]?.basis).toEqual({
		on: "recorded",
		judged: "marked by judge-3, not through a blind file",
	});
});
