// What the page reads of an experiment's comparisons, and that no read names a side before the judges are done.
import { afterEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { type ActivityRow, signedGrade } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { Experiment } from "../experiment";
import { activityResponse } from "../instance/read-api";
import { Lab } from "../lab";
import {
	comparedBench,
	filesOf,
	holds,
	judged,
	judgeFileRead,
	lineOf,
} from "./compare-bench";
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
	// the original alone is a baseline already
	const alone = stamp(bench);
	expect(alone).toBeString();
	await send("shorter", "2");
	const stamps = [alone, stamp(bench)];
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
	});
	// its samples, and nothing yet of what was found
	expect(detail?.pairs.some((pair) => "result" in pair)).toBe(false);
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
	const waits = () =>
		Experiment.detail(bench.context as never, "exp:1")?.waitsForHuman;
	expect(waits()).toBe("decision");
	await bench.decide(["v:c0x-2", "keep"], { agreed: "yes, keep it" });
	next();
	expect(waits()).toBeUndefined();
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
			number: 1,
			from: "original",
			comparison: 2,
			judged: { on: "comparison", n: 2 },
		},
	]);
	expect(all.decisions).toMatchObject([
		{ kind: "go on", basis: { on: "comparison", n: 1, look: true } },
		{ kind: "keep", humanWords: "yes, keep it" },
	]);
	expect(all.decisions[1]?.waits).toBeUndefined();
	expect(all.rubrics).toMatchObject([
		{ n: 1, criteria: [{ name: "clear" }, { name: "answers them" }] },
	]);
	// what is sent over HTTP is what is here: no number is lost on the way
	expect(JSON.parse(JSON.stringify(all))).toEqual(all);
});

test("what two compared versions say otherwise: one's request read against the other's, whichever it was made from", async () => {
	const { bench, send } = await made(6, { n: "1" });
	await send("shorter", "1");
	await send("kinder", "1");
	const against = (other?: string) =>
		Lab.context(bench.context as never, "c0x", "c0x-3", undefined, other)
			?.blocks.filter((block) => block.change)
			.map((block) => block.parentText);
	expect(against()).toEqual(["shorter"]);
	expect(against("c0x-2")).toEqual(["shorter"]);
	// the original has no system prompt: it was added
	expect(against("c0x")).not.toEqual(["shorter"]);
});

test("a difference in one precision everywhere; what rounds to 0.0 has no sign", () => {
	expect([0, 0.04, -0.04, 0.001, 0.05, -1.25, 2].map(signedGrade)).toEqual([
		"0.0",
		"0.0",
		"0.0",
		"0.0",
		"+0.1",
		"−1.3",
		"+2.0",
	]);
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
	// the original is in neither number
	expect((await bench.show("exp:1")).text).toContain(
		"1 of 1 version: no independent judge",
	);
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
	expect((await bench.show("exp:1")).text).not.toContain(
		"no independent judge",
	);
});

test("show compare:<n>: the verdict, then every pair under its case, the worse case first; a pair whole; show exp: a line a version", async () => {
	const { bench, send } = await made(8, { n: "2" });
	await send("shorter", "2");
	const before = await bench.show("exp:1");
	expect(before.text).not.toContain("versions:");
	// the first reply of one case is lost
	const rule = (one: string, two: string) =>
		/answer 16$/.test(one) || /answer 16$/.test(two)
			? holds("original")(one, two)
			: holds("shorter")(one, two);
	judged(await bench.compare(["v:c0x-2"]), rule);
	await bench.compare(["v:c0x-2"]);
	const shown = await bench.show("compare:1");
	expect(shown.address).toMatch(/\/compare:1$/);
	const lines = shown.text.split("\n");
	const rows = lines.filter((line) => line.startsWith("    compare:1/"));
	expect(rows).toHaveLength(16);
	// a case a line, the worse first, its pairs under it
	const listed = lines.findIndex((line) => line.startsWith("pairs, "));
	expect(lines[listed]).toMatch(
		/^pairs, 16 pairs on \d+ cases, the worse first:$/,
	);
	// a case's picks for v1, each criterion's of each pair
	expect(lines[listed + 1]).toMatch(/^ {2}c\dx {2}\d+ W · [1-9]\d* L · \d+ T$/);
	expect(rows[0]).toMatch(
		/^ {4}compare:1\/\d+ {2}\d of \d {2}clear lost, answers them lost {2}v1 call \d+ v:c\dx-2\/t:\d( reused)? · original call \d+ v:c\dx\/t:\d( reused)?$/,
	);
	const [pair = ""] = /compare:1\/\d+/.exec(rows[0] ?? "") ?? [];
	const one = await bench.show(pair);
	expect(one.address).toMatch(new RegExp(`/${pair}$`));
	expect(one.text).toContain("what is asked");
	expect(one.text).toContain("shorter answer 16");
	expect(one.text).toMatch(
		/judge clear lost \(by the rule: \d\); answers them lost/,
	);
	expect((await bench.show("compare:1/99")).exit).toBe(2);
	expect((await bench.show("compare:9")).exit).toBe(2);
	await bench.decide(["v:c0x-2", "keep", "it says less"]);
	const experiment = await bench.show("exp:1");
	expect(experiment.text).toContain(
		[
			"comparisons, newest first:",
			"  compare:1  v1 vs original  better on clear 94 % (79–100), answers them 94 % (79–100)  8 cases  2 judges  keep? human",
			"versions, newest first:",
			"  v1  vs original  2 judges  16/16 judged  $0.000056  keep? human",
			"  original  2 judges  16/16 judged  $0.000056  baseline",
		].join("\n"),
	);
});

test("a version sent under two experiments costs in each what was sent under it: the rows add up to the experiment's spend", async () => {
	const { bench, send } = await made(4, { n: "1" });
	await send("shorter", "1");
	await bench.experimentVerb({ end: true });
	await bench.experiment(50);
	await bench.resend({ tag: "t", n: "1" });
	const records = bench.context.records;
	for (const id of [1, 2]) {
		const held = Compare.in(
			bench.context as never,
			records.experiments.get(id) as never,
		);
		const rows = held.versions.reduce((sum, { cost }) => sum + (cost ?? 0), 0);
		expect(rows).toBeCloseTo(records.experiments.spendOf(id), 10);
	}
});

test("a read of an experiment, a comparison or a variant leads there in Activity, rows filed before too, never to a graph of its name", async () => {
	const { bench, send } = await made(4, { n: "1" });
	await send("shorter", "1");
	judged(await bench.compare(["v1"], { pairs: "1" }), holds("shorter"));
	await bench.compare(["v1"], { pairs: "1" });
	const { activity } = bench.context.records;
	// as they were filed: the address of the answer as a graph, a pair or a try as a run
	const filed = ["exp:1", "@exp", "compare:1", "v:c0x-2", "research_js"];
	for (const [at, graphId] of filed.entries())
		activity.add({
			kind: "verb",
			act: false,
			graphId,
			...(at === 2 ? { run: "1" } : at === 3 ? { run: "t:1" } : {}),
			command: `gbench show ${graphId}`,
			text: "read",
		});
	const rows = (await activityResponse(
		bench.context as never,
		new URL("http://x/?since=0"),
	).json()) as ActivityRow[];
	const placed = rows
		.slice(-filed.length)
		.map(({ graphId, run, lab, openExperiment }) => ({
			graphId,
			run,
			lab,
			openExperiment,
		}));
	expect(placed).toEqual(
		[
			{ openExperiment: "exp:1" },
			{ openExperiment: "exp:1" },
			{ openExperiment: "exp:1" },
			{ lab: "c0x" },
			{ graphId: "research_js" },
		].map((each) => ({
			graphId: undefined,
			run: undefined,
			lab: undefined,
			openExperiment: undefined,
			...each,
		})),
	);
});

test("a comparison with its judges sends its pairs, their samples and what they answer; what was found only once it is finished", async () => {
	const { bench, send } = await made(6, { n: "2" });
	await send("shorter", "2");
	const started = await bench.compare(["v1"]);
	// one judge has written its picks, the others not yet: still nothing of them
	const [first] = filesOf(started);
	const { picks, pairs } = judgeFileRead(first ?? "");
	writeFileSync(
		picks,
		pairs.map((pair) => lineOf(pair, holds("shorter"))).join("\n"),
	);
	await bench.compare(["v1"]);
	const out = Compare.detail(bench.context as never, 1);
	expect(out?.pairs.length).toBeGreaterThan(0);
	for (const pair of out?.pairs ?? []) {
		expect(pair).not.toHaveProperty("result");
		expect(pair).not.toHaveProperty("criteria");
		expect(pair).not.toHaveProperty("why");
		expect(pair.a.text.length).toBeGreaterThan(0);
		expect(pair.a).not.toHaveProperty("grades");
		expect(pair.b).not.toHaveProperty("grade");
	}
	expect(Object.keys(out?.facts ?? {}).length).toBeGreaterThan(0);
	expect((await bench.show("compare:1")).text).toContain("judging 1/2");
	judged(started, holds("shorter"));
	await bench.compare(["v1"]);
	const done = Compare.detail(bench.context as never, 1);
	expect(
		done?.pairs.every((pair) =>
			Object.values(pair.criteria ?? {}).every(({ pick }) => pick === "a"),
		),
	).toBe(true);
	expect(done?.pairs[0]).not.toHaveProperty("result");
});
