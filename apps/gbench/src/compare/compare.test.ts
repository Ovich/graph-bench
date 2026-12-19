// compare on node samples (node-replay §3 compare): readers and checks on one- and multi-node samples, pairwise both
// ways round with its interval, single grades against a threshold, paired deltas, --targets, --checks-only, the
// self-check's measures and the data-loss guard. Judges are stubbed by writing their answer files: no model, $0.
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
	ComparisonState,
	Rubric,
	RubricCriterion,
	VerbAnswer,
} from "@graph-bench/contracts";
import { selfCommand } from "../lib/self-command";
import type { VerbContext } from "../lib/verb-handler";
import { type ComparisonRecord, Records, type SampleRecord } from "../records";
import { marksOf } from "./checks";
import { compareVerbOf } from "./compare-verb";
import { showComparisonAnswer } from "./comparison-show";
import { readTextsOf } from "./index";
import { pairRowsOf } from "./pair-answers";
import { samplesRead } from "./sample-reading";
import { verdictsOf } from "./verdicts";
import { mixedCommitsOf } from "./version-codes";

const clock = () => new Date("2026-12-18T12:00:00Z");

const sampleOf = (
	id: string,
	nodes: Record<string, unknown>,
	sources: unknown = { question: "how many?" },
): SampleRecord => {
	const [, caseName = "", version = ""] = id.split("/");
	return {
		id,
		caseName,
		version,
		commit: "abc1234",
		nodes: Object.entries(nodes).map(([node, output]) => ({ node, output })),
		sources,
		calls: [],
		cost: 0,
		cache: { read: 0, write: 0 },
		ms: 1,
		at: clock().toISOString(),
	};
};

function benchWith(criteria: RubricCriterion[]) {
	const home = mkdtempSync(join(tmpdir(), "gbench-compare-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const samples: SampleRecord[] = [];
	const add = (sample: SampleRecord) => {
		samples.push(sample);
		records.samples.add(sample);
	};
	const rubric: Rubric = { criteria, at: clock().toISOString() };
	const verb = compareVerbOf({
		judged: () => ({
			n: 1,
			rubric,
			versions: [{ name: "original", original: true }, { name: "v2" }],
		}),
		samplesOf: (_, __, version) =>
			samples.filter((each) => each.version === version),
	});
	const context = {
		folder,
		clock,
		authHeader: undefined,
		records,
	} as VerbContext<Records>;
	const compare = (
		args: string[],
		flags: Record<string, string | boolean> = {},
		inputText?: string,
	) =>
		verb(context, {
			verb: "compare",
			args,
			flags,
			folder,
			...(inputText === undefined ? {} : { inputText }),
		});
	return { records, context, add, compare };
}

const stateOf = (answer: VerbAnswer) =>
	(answer.data as { comparison: ComparisonState }).comparison;

/** Every judge's answers written: a pairwise judge picks by `pick`, a single grader by `grade`. */
function answerEvery(
	{ context }: ReturnType<typeof benchWith>,
	answer: VerbAnswer,
	pick: (first: "a" | "b") => string,
	grade: (text: string) => number,
) {
	const { setup } = context.records.comparisons.get(
		stateOf(answer).n,
	) as ComparisonRecord;
	const firstOf = new Map(
		setup.files.flatMap((file) =>
			file.grader === "pairwise"
				? file.items.map(({ id, first }) => [id, first] as const)
				: [],
		),
	);
	for (const file of setup.files) {
		const text = readFileSync(file.path, "utf8");
		const lines = file.path.includes("pairwise")
			? [...text.matchAll(/^(p-[0-9a-f]{8})$/gm)].map(([, id]) =>
					JSON.stringify({
						pair: id,
						why: "stub",
						pick: pick(firstOf.get(id as string) as "a" | "b"),
					}),
				)
			: [...text.matchAll(/^(r-[0-9a-f]{8})\n {2}output:\n {4}(.*)$/gm)].map(
					([, id, shown]) =>
						JSON.stringify({
							reply: id,
							why: "stub",
							grade: grade(shown ?? ""),
						}),
				);
		writeFileSync(file.answers, lines.join("\n"));
	}
}

const pairwise: RubricCriterion = {
	name: "tone",
	asks: "Which reads warmer?",
	grader: "pairwise",
	nodes: ["draft"],
	scale: ["cold", "flat", "fair", "warm", "warmest"],
	guardrail: ["draft"],
};
const single: RubricCriterion = {
	name: "facts",
	asks: "Is every fact backed?",
	grader: "single",
	nodes: ["draft"],
	scale: ["none", "few", "half", "most", "all"],
	threshold: { min: 4, share: 0.8 },
};
const words: RubricCriterion = {
	name: "length",
	asks: "Within 2 to 4 words?",
	grader: "programmatic",
	nodes: ["draft"],
	check: "words 2-4",
	threshold: { share: 0.9 },
};

function withSixCases(bench: ReturnType<typeof benchWith>) {
	for (const of of ["c1", "c2", "c3", "c4", "c5", "c6"]) {
		bench.add(sampleOf(`exp:1/${of}/original/1`, { draft: `plain ${of}` }));
		bench.add(sampleOf(`exp:1/${of}/v2/1`, { draft: `warm reply ${of}` }));
	}
}

test("a sample reads as its node's output, several nodes each under its name, a reader's text, or left out", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-readers-"));
	mkdirSync(join(home, "readers"));
	writeFileSync(
		join(home, "readers", "lines.mjs"),
		`export default ({ nodes, sources }) => nodes.length ? nodes.map((n) => n.node + "=" + n.output.items.length).join(";") + " of " + sources.q : { leftOut: "nothing to read" };`,
	);
	const one = sampleOf("s/c/v/1", { draft: { items: [1, 2] } }, { q: "Q" });
	const two = sampleOf("s/c/v/2", { draft: "hi", review: { items: [3] } });
	const scripts = { recordsFolder: home, self: selfCommand() };
	const plain = samplesRead([one, two], ["draft"], scripts);
	expect(plain.get(one.id)).toBe('{\n  "items": [\n    1,\n    2\n  ]\n}');
	expect(plain.get(two.id)).toBe("hi");
	expect(samplesRead([two], "*", scripts).get(two.id)).toBe(
		'### draft\nhi\n\n### review\n{\n  "items": [\n    3\n  ]\n}',
	);
	expect(samplesRead([one], ["missing"], scripts).get(one.id)).toEqual({
		leftOut: "no output of missing",
	});
	const read = samplesRead([one, two], ["draft", "nope"], {
		...scripts,
		name: "lines",
	});
	expect(read.get(one.id)).toBe("draft=2 of Q");
	const none = samplesRead([two], ["nope"], { ...scripts, name: "lines" });
	expect(none.get(two.id)).toEqual({ leftOut: "nothing to read" });
});

test('a check declares its nodes ("*" or names) and gets { nodes, sources }; a built-in reads its --node', () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-checks-"));
	mkdirSync(join(home, "checks"));
	writeFileSync(
		join(home, "checks", "every.mjs"),
		`export const nodes = "*";\nexport default ({ nodes, arg }) => ({ pass: nodes.length >= Number(arg), why: nodes.map((n) => n.node).join(",") });`,
	);
	writeFileSync(
		join(home, "checks", "pair.mjs"),
		`export const nodes = ["draft", "review"];\nexport default ({ nodes, sources }) => nodes.length === 2 && sources.q === "Q" ? { pass: true } : null;`,
	);
	const sample = sampleOf(
		"s/c/v/1",
		{ plan: "p", draft: "one two three", review: "ok" },
		{ q: "Q" },
	);
	const scripts = { recordsFolder: home, self: selfCommand() };
	expect(
		marksOf([sample], "every 3", ["draft"], scripts).marks.get(sample.id),
	).toEqual({
		pass: true,
		why: "plan,draft,review",
	});
	expect(
		marksOf([sample], "pair", ["plan"], scripts).marks.get(sample.id),
	).toEqual({
		pass: true,
	});
	expect(
		marksOf([sample], "words 2-3 --node draft", "*", scripts).marks.get(
			sample.id,
		),
	).toEqual({ pass: true, why: "3 words, 2-3 asked" });
	expect(
		marksOf([sample], "words 1 --node review", "*", scripts).marks.get(
			sample.id,
		),
	).toEqual({ pass: true, why: "1 words, 1 asked" });
});

test("FIX5 NEW-9: a judge file holds the nodes' outputs, never what the node was given; a file past the bar is named with its size", async () => {
	const bench = benchWith([pairwise]);
	const given = { question: "the whole state the node was given" };
	for (const of of ["c1", "c2"]) {
		bench.add(
			sampleOf(`exp:1/${of}/original/1`, { draft: `plain ${of}` }, given),
		);
		bench.add(
			sampleOf(
				`exp:1/${of}/v2/1`,
				{ draft: `warm ${of} ${"x".repeat(60_000)}` },
				given,
			),
		);
	}
	const drawn = await bench.compare(["original", "v2"], {
		"judge-anyway": true,
	});
	const [file] = stateOf(drawn).files;
	const text = readFileSync(file?.path ?? "", "utf8");
	expect(text).toContain("plain c1");
	expect(text).not.toContain("the whole state the node was given");
	expect(text).not.toContain("what the node was given");
	// FIX10 NEW-16/17: nothing cut, and the file says so
	expect(text).toContain("Nothing here is cut");
	expect(text.replace(/\n {4}/g, "")).toContain("x".repeat(60_000));
	expect(drawn.text).toMatch(
		/judge file \S+pairwise-tone-1-1\.txt is \d+ KB, past 100 KB/,
	);
});

test("FIX8: a version re-pointed is compared at its current commit only; its older samples are left out and said", async () => {
	const bench = benchWith([words]);
	bench.records.versions.put({
		name: "v2",
		ref: "v2",
		commit: "6f20621aaaa",
		worktree: "",
		original: false,
		madeWorktree: false,
		changes: [],
	});
	for (const of of ["c1", "c2", "c3", "c4", "c5", "c6"]) {
		bench.add(sampleOf(`exp:1/${of}/original/1`, { draft: "plain one two" }));
		bench.add({
			...sampleOf(`exp:1/${of}/v2/1`, { draft: "old code words here" }),
			commit: "4dce053",
		});
		bench.add({
			...sampleOf(`exp:1/${of}/v2/2`, { draft: "new code" }),
			commit: "6f20621",
		});
	}
	const drawn = await bench.compare(["original", "v2"]);
	expect(drawn.exit).toBe(0);
	expect(stateOf(drawn).pairs).toBe(6);
	expect(drawn.text).toContain(
		"v2: 6 samples of an older commit (4dce053) left out",
	);
	const pairs = bench.records.comparisons.get(stateOf(drawn).n)?.setup.pairs;
	expect(pairs?.every((pair) => pair.b.endsWith("/2"))).toBe(true);
});

test("FIX8: a comparison drawn before the rule over two commits of one version is said as a warning", () => {
	const bench = benchWith([words]);
	const ids = ["1", "2"].map((k, at) => {
		const sample = {
			...sampleOf(`exp:1/c1/v2/${k}`, { draft: "x" }),
			commit: at ? "6f20621" : "4dce053",
		};
		bench.add(sample);
		bench.add(sampleOf(`exp:1/c1/original/${k}`, { draft: "y" }));
		return k;
	});
	const pairs = ids.map((k) => ({
		id: `p${k}`,
		case: "c1",
		a: `exp:1/c1/original/${k}`,
		b: `exp:1/c1/v2/${k}`,
	}));
	expect(
		mixedCommitsOf(bench.records, { a: "original", b: "v2", pairs }),
	).toEqual([{ version: "v2", commits: ["4dce053", "6f20621"] }]);
});

test("GUI-2: the draw keeps each sample's text as its judges read it, the same text its judge file holds", async () => {
	const bench = benchWith([pairwise]);
	withSixCases(bench);
	const drawn = await bench.compare(["original", "v2"]);
	const setup = bench.records.comparisons.get(stateOf(drawn).n)?.setup;
	const [file] = stateOf(drawn).files;
	const judged = readFileSync(file?.path ?? "", "utf8");
	const sample = "exp:1/c1/v2/1";
	const read = readTextsOf(setup ?? {}, sample);
	expect(read).toEqual([{ readings: ["tone"], text: "warm reply c1" }]);
	const shown = (read[0]?.text ?? "")
		.split("\n")
		.map((line) => `    ${line}`)
		.join("\n");
	expect(judged).toContain(shown);
});

test("pairwise both ways round, its win rate's interval and per-case deltas; single grades against the threshold; checks", async () => {
	const bench = benchWith([pairwise, single, words]);
	withSixCases(bench);
	const drawn = await bench.compare(["original", "v2"]);
	expect(drawn.exit).toBe(0);
	const files = stateOf(drawn).files;
	expect(files.map((file) => file.path.split(/[\\/]/).at(-1))).toEqual([
		"pairwise-tone-1-1.txt",
		"pairwise-tone-1-2.txt",
		"single-facts-1.txt",
	]);
	expect(drawn.text).toContain("judge files waiting");
	// SH-6: the answer line's shape, never a value a judge could copy
	const [pairwiseFile, , singleFile] = files.map((file) =>
		readFileSync(file.path, "utf8"),
	);
	expect(pairwiseFile).toContain('"pick":"<A|tie|B>"');
	expect(singleFile).toContain('"grade":<1-5>');
	expect(`${pairwiseFile}${singleFile}`).not.toContain("3fa91c20");
	// v2 picked in both orders on every pair; v2 graded 5, the original 3
	answerEvery(
		bench,
		drawn,
		(first) => (first === "a" ? "B" : "A"),
		(shown) => (shown.startsWith("warm") ? 5 : 3),
	);
	const read = await bench.compare(["original", "v2"]);
	const [tone, facts, length] = stateOf(read).verdicts;
	expect(tone?.answered).toEqual({ count: 12, of: 12 });
	expect(tone?.standing).toBe("better");
	expect(tone?.winRate?.value).toBe(1);
	// 6 of 6 at 95 %: t(5) 2.571 over 6, as a rate
	expect(tone?.winRate?.low).toBeCloseTo(1 - 2.571 / 12, 3);
	// a comparison drawn before this interval reads as it was shown: Wilson 6 of 6 at 95 %
	const { setup } = bench.context.records.comparisons.get(
		1,
	) as ComparisonRecord;
	const [older] = verdictsOf(
		{ ...setup, winRateBy: undefined },
		bench.context.records.comparisons.judgements(1),
	);
	expect(older?.winRate?.low).toBeCloseTo(0.6097, 3);
	// and is told apart from one read today
	const { records } = bench.context;
	records.comparisons.add(1, () => ({
		...setup,
		winRateBy: undefined,
		threads: undefined,
	}));
	records.comparisons.judged(2, records.comparisons.judgements(1));
	expect(showComparisonAnswer(bench.context, "compare:2").text).toContain(
		"v2 better by older rules, 0 of 6 cases lost",
	);
	expect(read.text).not.toContain("older rules");
	expect(tone?.guardrail).toBe("no drop seen");
	expect(read.text).toContain("v2 better, 0 of 6 cases lost");
	expect(read.text).toContain(
		"guardrail: no drop seen in 6 cases · judge unchecked\n",
	);
	expect(read.text).toContain(
		"v2 no clear difference: -0.43 to +0.43 would look the same",
	);
	expect(tone?.deltas).toHaveLength(6);
	expect(facts?.difference?.value).toBe(2);
	expect(facts?.standing).toBe("better");
	expect(facts?.threshold).toEqual({ a: "below bar", b: "meets" });
	// "plain cN" is 2 words, "warm reply cN" 3: both pass
	expect(length?.sides).toEqual({ a: 1, b: 1 });
	expect(length?.standing).toBe("no clear difference");
	expect(read.text).not.toContain("judge files waiting");
	const shown = showComparisonAnswer(bench.context, "compare:1/p1");
	expect(shown.text).toContain("tone · a shown first: v2 · stub");
	expect(shown.text).toContain("facts · b: 5 · stub");
	const record = bench.context.records.comparisons.get(1);
	const [row] = record ? pairRowsOf(bench.context.records, record) : [];
	expect(row?.readings).toEqual([
		{ reading: "tone", criterion: "tone", grader: "pairwise", bShare: 1 },
		{ reading: "facts", criterion: "facts", grader: "single", a: 3, b: 5 },
		{
			reading: "length",
			criterion: "length",
			grader: "programmatic",
			a: 1,
			b: 1,
		},
	]);
});

test("paired deltas go lowest first, and a guardrail breached when the cases go down clearly", async () => {
	const bench = benchWith([pairwise]);
	withSixCases(bench);
	const drawn = await bench.compare(["original", "v2"]);
	// the original picked both ways round: v2 worse on every case
	answerEvery(
		bench,
		drawn,
		(first) => (first === "a" ? "A" : "B"),
		() => 3,
	);
	const [tone] = stateOf(await bench.compare(["original", "v2"])).verdicts;
	expect(tone?.standing).toBe("worse");
	expect(tone?.guardrail).toBe("breached");
	expect(tone?.deltas.map((each) => each.delta)).toEqual([
		-1, -1, -1, -1, -1, -1,
	]);
});

test("a judge that picks whichever reply it is shown first disagrees across orders on every pair", async () => {
	const bench = benchWith([pairwise]);
	withSixCases(bench);
	const drawn = await bench.compare(["original", "v2"]);
	answerEvery(
		bench,
		drawn,
		() => "A",
		() => 3,
	);
	await bench.compare(["original", "v2"]);
	const record = bench.context.records.comparisons.get(1);
	const rows = record ? pairRowsOf(bench.context.records, record) : [];
	expect(rows).toHaveLength(6);
	expect(rows.every((row) => row.readings[0]?.ordersDisagree)).toBe(true);
	expect(rows[0]?.readings[0]?.bShare).toBe(0.5);
});

test("--targets judges only the criteria named; --checks-only runs only the programmatic ones, no judge", async () => {
	const bench = benchWith([pairwise, single, words]);
	withSixCases(bench);
	const targeted = await bench.compare(["original", "v2"], {
		targets: "facts",
	});
	expect(stateOf(targeted).verdicts.map((each) => each.reading)).toEqual([
		"facts",
	]);
	const unknown = await bench.compare(["original", "v2"], { targets: "nope" });
	expect(unknown.exit).toBe(2);
	const checks = await bench.compare(["original", "v2"], {
		"checks-only": true,
	});
	const state = stateOf(checks);
	expect(state.files).toEqual([]);
	expect(state.verdicts.map((each) => each.reading)).toEqual(["length"]);
	expect(state.verdicts[0]?.sides).toEqual({ a: 1, b: 1 });
});

test("the self-check measures position consistency and test-retest; an unmeasured criterion is never failed", async () => {
	const bench = benchWith([pairwise, single, words]);
	for (const of of ["c1", "c2", "c3"])
		for (const k of [1, 2])
			bench.add(
				sampleOf(`exp:1/${of}/original/${k}`, { draft: `text ${of} ${k}` }),
			);
	const drawn = await bench.compare(["original", "original"]);
	const names = stateOf(drawn).files.map((file) =>
		file.path.split(/[\\/]/).at(-1),
	);
	expect(names).toContain("single-facts-1-again.txt");
	// always A: the same pick by position, never by content; grades within one point
	answerEvery(
		bench,
		drawn,
		() => "A",
		(shown) => (shown.endsWith("1") ? 4 : 3),
	);
	const [tone, facts, length] = stateOf(
		await bench.compare(["original", "original"]),
	).verdicts;
	expect(tone?.selfCheck).toEqual({
		measure: "position consistency",
		agreement: { count: 0, of: 3 },
		state: "fails",
	});
	expect(facts?.selfCheck).toEqual({
		measure: "test-retest",
		agreement: { count: 6, of: 6 },
		state: "holds",
	});
	expect(length?.selfCheck?.state).toBe("unmeasured");
});

test("a comparison its judges answered is never drawn again: new samples are refused and its answers kept", async () => {
	const bench = benchWith([pairwise]);
	withSixCases(bench);
	const drawn = await bench.compare(["original", "v2"]);
	const [file] = stateOf(drawn).files;
	writeFileSync(file?.answers ?? "", '{"pair":"p-00000000","pick":"A"}\n');
	bench.add(sampleOf("exp:1/c1/original/2", { draft: "plain again" }));
	bench.add(sampleOf("exp:1/c1/v2/2", { draft: "warm again" }));
	const refused = await bench.compare(["original", "v2"]);
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("has answers from its judges");
	expect(readFileSync(file?.answers ?? "", "utf8")).toContain("p-00000000");
	expect(existsSync(file?.path ?? "")).toBe(true);
	const again = await bench.compare(["original", "v2"], { again: true });
	expect(stateOf(again).n).toBe(2);
	expect(stateOf(again).pairs).toBe(7);
});

test("one no judge answered is drawn again in place when its samples change", async () => {
	const bench = benchWith([pairwise]);
	withSixCases(bench);
	await bench.compare(["original", "v2"]);
	bench.add(sampleOf("exp:1/c1/original/2", { draft: "plain again" }));
	bench.add(sampleOf("exp:1/c1/v2/2", { draft: "warm again" }));
	const redrawn = await bench.compare(["original", "v2"]);
	expect(redrawn.text).toContain("compare:1 drawn again");
	expect(stateOf(redrawn).pairs).toBe(7);
});

test("FIX6 S-4: --picks takes a judge's lines into the file holding each id; the first answer stands, a bad line is named", async () => {
	const bench = benchWith([pairwise, single]);
	withSixCases(bench);
	const refusedFirst = await bench.compare(
		["original", "v2"],
		{ picks: "-" },
		"",
	);
	expect(refusedFirst.exit).toBe(2);
	expect(refusedFirst.text).toContain("draw it first");
	const drawn = await bench.compare(["original", "v2"]);
	const [first, , singleFile] = stateOf(drawn).files;
	const pairIds = [
		...readFileSync(first?.path ?? "", "utf8").matchAll(/^(p-[0-9a-f]{8})$/gm),
	].map(([, id]) => id as string);
	const replyId = readFileSync(singleFile?.path ?? "", "utf8").match(
		/^(r-[0-9a-f]{8})$/m,
	)?.[1];
	const lines = [
		JSON.stringify({ pair: pairIds[0], why: "warmer", pick: "B" }),
		JSON.stringify({ pair: pairIds[0], why: "again", pick: "A" }),
		JSON.stringify({ pair: pairIds[1], why: "?", pick: "maybe" }),
		JSON.stringify({ pair: "p-ffffffff", why: "x", pick: "A" }),
		JSON.stringify({ reply: replyId, why: "backed", grade: 4 }),
		"not json",
	].join("\n");
	const taken = await bench.compare(["original", "v2"], { picks: "-" }, lines);
	expect(taken.exit).toBe(1);
	expect(taken.text).toContain("2 answers taken, 4 set aside");
	expect(taken.text).toContain("the first answer stands");
	expect(taken.text).toContain(
		"no judge file of this comparison holds p-ffffffff",
	);
	expect(taken.text).toContain('pick is "A", "B" or "tie"');
	const written = readFileSync(first?.answers ?? "", "utf8");
	expect(written).toContain('"pick":"B"');
	expect(written).not.toContain('"pick":"A"');
	expect(readFileSync(singleFile?.answers ?? "", "utf8")).toContain(
		'"grade":4',
	);
	// never drawn again once answered this way: its answers stay
	expect(stateOf(taken).n).toBe(stateOf(drawn).n);
});

test("FIX6 S-3: a comparison's answer names the readers and checks folders", async () => {
	const bench = benchWith([pairwise]);
	withSixCases(bench);
	const drawn = await bench.compare(["original", "v2"]);
	const folder = bench.records.project.recordsFolder;
	expect(drawn.text).toContain(`readers: ${join(folder, "readers")}`);
	expect(drawn.text).toContain(`checks: ${join(folder, "checks")}`);
});
