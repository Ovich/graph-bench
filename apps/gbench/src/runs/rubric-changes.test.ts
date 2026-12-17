// A rubric that changes: as the human asked, at once; as the agent proposes, with their yes and not before. What is with its
// judges ends under the one it began with, and the same answers can be judged by the new one, nothing sent.
import { afterEach, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { Experiment } from "../experiment";
import type { ExperimentRecord } from "../records";
import {
	comparedBench,
	filesOf,
	holds,
	judged,
	judgeFileRead,
	lineOf,
	RUBRIC,
} from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
const made = async (...args: Parameters<typeof comparedBench>) => {
	const all = await comparedBench(...args);
	benches.push(all.bench);
	return all;
};
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

const CHANGED = [
	{ name: "clear", asks: "Does a child understand it?" },
	{ name: "dates", asks: "Is every date right?" },
];
const given = JSON.stringify({ good: CHANGED });
const changed = (
	bench: TagBench,
	flags: Record<string, string>,
	text = given,
) => bench.experimentVerb({ rubric: "r.json", ...flags }, text);
const recordOf = (bench: TagBench) =>
	bench.context.records.experiments.get(1) as ExperimentRecord;
const read = (bench: TagBench) =>
	Compare.in(bench.context as never, recordOf(bench));
/** Judges who grade by the criteria their own file names. */
const judgedBy = (
	answer: Parameters<typeof filesOf>[0],
	names: typeof CHANGED,
) => {
	for (const path of filesOf(answer)) {
		const { picks, pairs } = judgeFileRead(path);
		writeFileSync(
			picks,
			pairs.map((pair) => lineOf(pair, holds("shorter"), names)).join("\n"),
		);
	}
};

test("as the human asked: one command, at once, with their words, and old and new side by side", async () => {
	const { bench } = await made(2);
	const answer = await changed(bench, { agreed: "ask for the dates too" });
	expect(answer.exit).toBe(EXIT.done);
	expect(answer.text).toContain(
		'rubric 2 of exp:1 holds from the next comparison on: "ask for the dates too"',
	);
	expect(answer.text).toContain(
		'  reworded clear: "Is it understood on one reading?" is now "Does a child understand it?"',
	);
	expect(answer.text).toContain("  added    dates: Is every date right?");
	expect(answer.text).toContain(
		"  dropped  answers them: Does it meet what was asked?",
	);
	expect(read(bench)).toMatchObject({
		rubrics: [
			{ n: 1, criteria: RUBRIC, humanWords: "go" },
			{
				n: 2,
				criteria: CHANGED,
				humanWords: "ask for the dates too",
				changes: {
					added: ["dates"],
					dropped: ["answers them"],
					reworded: ["clear"],
				},
			},
		],
	});
	expect((await bench.show("exp:1")).text).toContain(
		'): "ask for the dates too"',
	);
});

test("as the agent proposes: nothing changes and nothing stops until their yes; their no leaves it as it is", async () => {
	const { bench, send } = await made(6);
	expect((await changed(bench, {})).text).toContain(
		"a change of the rubric is the human's",
	);
	const stamp = () =>
		Experiment.detail(bench.context as never, "exp:1")?.comparisonsAt;
	const before = stamp();
	const proposed = await changed(bench, { why: "wrong dates win" });
	expect(proposed.next).toEqual([
		"gbench experiment --agreed '<their words>'",
		"gbench experiment --rubric keep --agreed '<their words>'",
	]);
	expect(proposed.text).toContain("  added    dates: Is every date right?");
	const waits = () =>
		Experiment.list(bench.context as never).experiments[0]?.waitsForHuman;
	expect(waits()).toBe("decision");
	expect(stamp()).not.toBe(before);
	expect(read(bench)).toMatchObject({
		rubrics: [{ n: 1 }],
		rubricProposed: { why: "wrong dates win", criteria: CHANGED },
	});
	expect((await bench.show("exp:1")).text).toContain(
		"human needed: a change of the rubric: wrong dates win",
	);
	// the work goes on under the one in force
	await send("shorter");
	judged(await bench.compare(["v1"]), holds("shorter"));
	expect((await bench.compare(["v1"])).data).toMatchObject({ rubric: 1 });
	await bench.experimentVerb({ rubric: "keep", agreed: "no, leave it" });
	expect(waits()).toBeUndefined();
	expect(read(bench)).not.toHaveProperty("rubricProposed");
	await changed(bench, { why: "wrong dates win" });
	const yes = await bench.experimentVerb({ agreed: "yes, do" });
	expect(yes.next).toEqual(["gbench compare --again"]);
	expect(read(bench).rubrics[1]).toMatchObject({
		n: 2,
		why: "wrong dates win",
		humanWords: "yes, do",
	});
});

test("--again judges the same answers by the new rubric and sends nothing; what was with its judges ends under its own", async () => {
	const { bench, send } = await made(8);
	await send("shorter");
	await bench.experimentVerb({ version: "v1", targets: "clear" });
	const out = await bench.compare(["v1"]);
	await changed(bench, { agreed: "dates too" });
	expect(filesOf(out)).toHaveLength(3);
	judged(out, holds("shorter"));
	const old = await bench.compare(["v1"]);
	expect(old.data).toMatchObject({ n: 1, rubric: 1 });
	expect((old.data as { numbers: object }).numbers).toMatchObject({
		evidence: [{ criterion: "clear" }, { criterion: "answers them" }],
	});
	expect(old.next).toEqual(["gbench compare v1 original --again"]);
	const sent = bench.total();
	const again = await bench.compare([], { again: true });
	const file = readFileSync(filesOf(again)[0] ?? "", "utf8");
	expect(file).toContain("Is every date right?");
	expect(file).not.toContain("Does it meet what was asked?");
	judgedBy(again, CHANGED);
	const said = await bench.compare([], { again: true });
	expect(bench.total()).toBe(sent);
	expect(said.data).toMatchObject({ n: 2, rubric: 2, again: 1 });
	expect(said.text).toContain(
		"the samples of compare:1 by rubric 2: its grades are not set against these",
	);
	const answersOf = (n: number) =>
		bench.context.records.comparisons
			.pairsOf(n)
			.map(({ case: of, a, b }) => [of, a, b]);
	expect(answersOf(2)).toEqual(answersOf(1));
	// judged by it already: its answer, no other judge
	expect((await bench.compare(["v1"], { again: true })).data).toMatchObject({
		n: 2,
	});
	expect((await bench.compare(["v1"])).data).toMatchObject({ n: 2 });
	expect(said.next).toEqual(["gbench decide v1 keep '<reason>'"]);
});

test("good in one sentence: a decision and a comparison lead to a rubric; a proposed mandate takes none", async () => {
	const { bench, send } = await made(6, { good: "it reads well" });
	await send("shorter");
	const line = "gbench experiment --rubric '<file>' --why '<why>'";
	expect((await bench.decide(["v1", "keep", "x"])).next).toEqual([line]);
	expect((await bench.compare(["v1"])).next).toEqual([line]);
	expect(read(bench).rubrics).toEqual([]);
	expect((await changed(bench, { why: "x" }, '"one sentence"')).text).toContain(
		"rubric refused: rubric:",
	);
	const answer = await changed(bench, { agreed: "yes, like this" });
	expect(answer.text).toContain("  before, one sentence: it reads well");
	expect(read(bench).rubrics).toMatchObject([{ n: 1, criteria: CHANGED }]);
	expect(filesOf(await bench.compare(["v1"]))).toHaveLength(3);
});

test("a keep rests on the rubric in force, its confirmation too; the human's word allows the older one, said", async () => {
	const { bench, send } = await made(8);
	await send("shorter");
	await bench.experimentVerb({ version: "v1", targets: "clear" });
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	await changed(bench, { agreed: "dates too" });
	const refused = await bench.decide(["v1", "keep", "better"]);
	expect([refused.exit, refused.next]).toEqual([
		EXIT.refused,
		["gbench compare v1 --again"],
	]);
	expect(refused.text).toContain(
		"compare:1 against the original, better on its targets, under rubric 1, and another holds now",
	);
	expect((await bench.decide(["v1", "go-on", "better"])).text).toContain(
		"rests on compare:1 against the original, better on its targets, under rubric 1",
	);
	const theirs = await bench.decide(["v1", "keep", "better"], {
		agreed: "keep it",
	});
	expect(theirs.text).toContain(
		"rests on the human; beside it, compare:1 against the original, better on its targets, under rubric 1",
	);
	// confirmed under rubric 2, then the rubric changes once more: the same new answers, judged again, nothing sent
	for (const version of ["v1", "original"])
		await bench.resend({ tag: "t", version, n: "3" });
	judgedBy(await bench.compare(["v1", "original"], { fresh: true }), CHANGED);
	expect((await bench.compare(["v1", "original"])).text).toContain(
		"is kept; on fresh samples its targets held up and the guardrails held (compare:2).",
	);
	await changed(
		bench,
		{ agreed: "as it was" },
		JSON.stringify({
			good: RUBRIC.map(({ name, asks }) => ({ name, asks })),
		}),
	);
	const sent = bench.total();
	const shown = await bench.show("exp:1");
	expect(shown.text).toContain(
		'Unconfirmed under rubric 3 · confirmed under rubric 2 (compare:2): v1 "shorter" is kept. To check: fresh samples from both, judged again.',
	);
	expect(shown.text).not.toContain("may be luck");
	expect(read(bench).decisions.at(-1)?.confirmation).toMatchObject({
		state: "waiting",
		by: [],
		older: { n: 2, found: "better", rubric: 2, now: 3 },
	});
	const due = () => Experiment.dueLine(bench.context as never);
	expect(due()).toBe("gbench compare v1 original --again");
	const again = await bench.compare(["v1", "original"], { again: true });
	expect(due()).toBe("gbench compare v1 original");
	judged(again, holds("shorter"));
	expect(
		(await bench.compare(["v1", "original"], { again: true })).text,
	).toContain(
		"on fresh samples its targets held up and the guardrails held (compare:3).",
	);
	expect(read(bench).decisions.at(-1)?.confirmation?.older).toBeUndefined();
	expect(bench.total()).toBe(sent);
});

test("a comparison that could not confirm the keep under its own rubric is no finding under the next one: new answers are drawn", async () => {
	const { bench, send, cases } = await made(8);
	await send("shorter");
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	await bench.decide(["v1", "keep", "better"], { agreed: "keep it" });
	// new answers on six of the eight cases the keep rests on
	for (const of of cases.slice(0, 6))
		for (const variant of [`v:${of}`, `v:${of}-2`])
			await bench.resend({ n: "3" }, [variant]);
	judged(
		await bench.compare(["v1", "original"], { fresh: true }),
		holds("shorter"),
	);
	expect((await bench.compare(["v1", "original"])).text).toContain(
		"it confirms nothing of the keep: on 6 of 8 cases",
	);
	await changed(bench, { agreed: "dates too" });
	expect(read(bench).decisions.at(-1)?.confirmation?.older).toBeUndefined();
	expect((await bench.show("exp:1")).text).toContain("may be luck");
	expect(Experiment.dueLine(bench.context as never)).not.toContain("--again");
});

test("the judge's own instructions are said with the criteria: new, changed by how many lines, dropped; whole with --all", async () => {
	const { bench } = await made(6);
	const path = join(bench.context.records.project.folder, "coach.md");
	const give = (text: string, how: Record<string, string>) => {
		writeFileSync(path, text);
		return changed(
			bench,
			how,
			JSON.stringify({ good: RUBRIC, judge: "coach.md" }),
		);
	};
	const whole = "; whole: gbench show '@exp' --all";
	const first = await give("You read as a coach.\nBe strict.", {
		agreed: "yes",
	});
	expect(first.text).toMatch(/judge {4}coach@\w{4}, 31 characters, new; whole/);
	const shown = (await bench.show("exp:1")).text;
	expect(shown).toMatch(/^judge: coach@\w{4}, 31 characters; whole/m);
	expect(shown).not.toContain("You read as a coach.");
	// proposed: what changes is said, and can be read before the yes
	const next = await give("You read as a coach.\nBe fair.\nNo more.", {
		why: "fairer",
	});
	expect(next.text).toContain(`characters, changed, 3 lines${whole}`);
	const all = (await bench.show("exp:1", { all: true })).text;
	expect(all).toContain("Be strict.");
	expect(all).toContain("Be fair.");
	expect(read(bench).rubricProposed?.judgeWords).toMatch(
		/^coach@\w{4}, 38 characters, changed, 3 lines$/,
	);
	const dropped = await changed(bench, { agreed: "no coach" });
	expect(dropped.text).toMatch(/judge {4}none, coach@\w{4} dropped$/m);
});
