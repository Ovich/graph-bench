// A comparison on a step's samples: readers and checks, a judge's file, pairs shown both ways round, grades and answers on
// each output alone, shares and references, what two versions' cases settle, and what an edit of the questions keeps.
// Judges are stood in for by writing their answer files: no model, $0.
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
import type { RubricCriterion } from "@graph-bench/contracts";
import { selfCommand } from "../lib/self-command";
import { type ComparisonRecord, Records, type SampleRecord } from "../records";
import { marksOf } from "./checks";
import type { JudgedExperiment } from "./comparison-for";
import { showComparisonAnswer } from "./comparison-show";
import { Compare, readTextsOf, shareOf } from "./index";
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

const CASES = ["c1", "c2", "c3", "c4", "c5", "c6"];

function benchWith(criteria: RubricCriterion[], cases = CASES) {
	const home = mkdtempSync(join(tmpdir(), "gbench-compare-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const samples: SampleRecord[] = [];
	const experiment: JudgedExperiment = {
		n: 1,
		criteria,
		rubric: 1,
		versions: [{ name: "original", original: true }, { name: "v2" }],
		cases: { tuning: cases, test: ["held"] },
		replays: 1,
		samplesOf: (version) => samples.filter((each) => each.version === version),
	};
	return {
		records,
		experiment,
		add: (sample: SampleRecord) => {
			samples.push(sample);
			records.samples.add(sample);
		},
		/** The comparison as the samples and the questions are now. */
		draw: (a = "original", b = "v2", more: Partial<JudgedExperiment> = {}) =>
			Compare.drawn({ records }, { ...experiment, ...more }, { a, b }),
		/** Each question's verdict, the answers written since read in. */
		verdicts: ({ n }: ComparisonRecord) => {
			Compare.readJudgesNow(records);
			return Compare.stateOf(records, n)?.verdicts ?? [];
		},
	};
}

/** Every judge's answers written: a pairwise judge picks by `pick`, the others by `grade` or `says`. */
function answerEvery(
	{ setup }: ComparisonRecord,
	pick: (first: "a" | "b") => string = () => "tie",
	grade: (text: string) => number = () => 3,
	says: (text: string, path: string) => string = () => "yes",
) {
	for (const file of setup.files) {
		if (existsSync(file.answers)) continue;
		const text = readFileSync(file.path, "utf8");
		const firstOf = new Map(
			file.grader === "pairwise"
				? file.items.map(({ id, first }) => [id, first] as const)
				: [],
		);
		const lines =
			file.grader === "pairwise"
				? [...text.matchAll(/^(p-[0-9a-f]{8})$/gm)].map(([, pair = ""]) => ({
						pair,
						why: "stub",
						pick: pick(firstOf.get(pair) as "a" | "b"),
					}))
				: [...text.matchAll(/^(r-[0-9a-f]{8})\n {2}output:\n {4}(.*)$/gm)].map(
						([, reply, shown = ""]) => ({
							reply,
							why: "stub",
							grade: grade(shown),
							answer: says(shown, file.path),
						}),
					);
		writeFileSync(
			file.answers,
			lines.map((each) => JSON.stringify(each)).join("\n"),
		);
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
const yesOrNo: RubricCriterion = {
	name: "warm",
	asks: "Is it warm?",
	grader: "yes or no",
	nodes: ["draft"],
};
const words: RubricCriterion = {
	name: "length",
	asks: "Within 2 to 4 words?",
	grader: "programmatic",
	nodes: ["draft"],
	check: "words 2-4",
	threshold: { share: 0.9 },
};

function withEveryCase(
	bench: ReturnType<typeof benchWith>,
	replyOf = (name: string) => `warm reply ${name}`,
) {
	for (const name of bench.experiment.cases.tuning) {
		bench.add(sampleOf(`exp:1/${name}/original/1`, { draft: `plain ${name}` }));
		bench.add(sampleOf(`exp:1/${name}/v2/1`, { draft: replyOf(name) }));
	}
}

const picksV2 = (first: "a" | "b") => (first === "a" ? "B" : "A");
const namesIn = ({ setup }: ComparisonRecord) =>
	setup.files.map(({ path }) => path.split(/[\\/]/).at(-1));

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

test("a check declares its nodes and gets them with the sources and the case's reference; it answers pass, fail or a share", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-checks-"));
	mkdirSync(join(home, "checks"));
	const check = (name: string, text: string) =>
		writeFileSync(join(home, "checks", `${name}.mjs`), text);
	check(
		"every",
		`export const nodes = "*";\nexport default ({ nodes, arg }) => ({ pass: nodes.length >= Number(arg), why: nodes.map((n) => n.node).join(",") });`,
	);
	check(
		"pair",
		`export const nodes = ["draft", "review"];\nexport default ({ nodes, sources }) => nodes.length === 2 && sources.q === "Q" ? { pass: true } : null;`,
	);
	check(
		"held",
		`export const nodes = ["draft"];\nexport default ({ nodes, reference }) => { const right = reference.filter((word) => nodes[0].output.includes(word)); return { right: right.length, of: reference.length, why: "no four" }; };`,
	);
	const sample = sampleOf(
		"s/c/v/1",
		{ plan: "p", draft: "one two three", review: "ok" },
		{ q: "Q" },
	);
	const scripts = { recordsFolder: home, self: selfCommand() };
	const markOf = (name: string, nodes: string[] | "*", references = {}) =>
		marksOf([sample], name, nodes, { ...scripts, references }).marks.get(
			sample.id,
		);
	expect(markOf("every 3", ["draft"])).toEqual({
		value: 1,
		why: "plan,draft,review",
	});
	expect(markOf("pair", ["plan"])).toEqual({ value: 1 });
	expect(markOf("words 2-3 --node draft", "*")).toEqual({
		value: 1,
		why: "3 words, 2-3 asked",
	});
	expect(markOf("words 1 --node review", "*")).toEqual({
		value: 1,
		why: "1 words, 1 asked",
	});
	const share = markOf("held", ["draft"], { c: ["one", "two", "four"] });
	expect(share).toEqual({ value: 2 / 3, why: "2 of 3 right: no four" });
	expect(shareOf((share as { why: string }).why)).toEqual({ right: 2, of: 3 });
});

test("a judge file holds the step's outputs whole, never what the step was given, and the answer's shape, never a value to copy", () => {
	const bench = benchWith([pairwise, single, yesOrNo]);
	const given = { question: "the whole state the node was given" };
	const long = "x".repeat(6_000);
	for (const name of CASES) {
		bench.add(
			sampleOf(`exp:1/${name}/original/1`, { draft: `plain ${name}` }, given),
		);
		bench.add(
			sampleOf(`exp:1/${name}/v2/1`, { draft: `warm ${name} ${long}` }, given),
		);
	}
	const drawn = bench.draw();
	expect(namesIn(drawn)).toEqual([
		"pairwise-tone-1-1.txt",
		"pairwise-tone-1-2.txt",
		"single-facts-1.txt",
		"single-warm-1.txt",
	]);
	const [pairs = "", , grades = "", answers = ""] = drawn.setup.files.map(
		({ path }) => readFileSync(path, "utf8"),
	);
	for (const text of [pairs, grades, answers]) {
		expect(text).toContain("plain c1");
		expect(text).not.toContain("the whole state the node was given");
		expect(text).not.toMatch(/original|v2/);
		expect(text).toContain("Nothing here is cut");
		expect(text.replace(/\n {4}/g, "")).toContain(long);
	}
	expect(pairs).toContain('"pick":"<A|tie|B>"');
	expect(grades).toContain('"grade":<1-5>');
	expect(grades).toContain("   5  all");
	expect(answers).toContain('"answer":"<yes|no>"');
	expect(answers).toContain(
		'answer it of each output, "yes" or "no"'.replace("a", "A"),
	);
	const read = readTextsOf(drawn.setup, "exp:1/c1/original/1");
	expect(read).toEqual([
		{ readings: ["tone", "facts", "warm"], text: "plain c1" },
	]);
});

test("a version re-pointed is compared at its current commit only; a comparison drawn before that rule says both", () => {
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
	for (const name of CASES) {
		bench.add(sampleOf(`exp:1/${name}/original/1`, { draft: "plain one two" }));
		for (const [k, commit] of [
			[1, "4dce053"],
			[2, "6f20621"],
		] as const)
			bench.add({
				...sampleOf(`exp:1/${name}/v2/${k}`, { draft: "its words here" }),
				commit,
			});
	}
	const { pairs } = bench.draw().setup;
	expect(pairs).toHaveLength(6);
	expect(pairs.every((pair) => pair.b.endsWith("/2"))).toBe(true);
	const both = ["1", "2"].map((k) => ({
		id: `p${k}`,
		case: "c1",
		a: "exp:1/c1/original/1",
		b: `exp:1/c1/v2/${k}`,
	}));
	expect(
		mixedCommitsOf(bench.records, { a: "original", b: "v2", pairs: both }),
	).toEqual([{ version: "v2", commits: ["4dce053", "6f20621"] }]);
});

test("pairs both ways round with the win rate's interval and each case's difference; grades against their bar; a yes or no; a check", () => {
	const bench = benchWith([pairwise, single, yesOrNo, words]);
	withEveryCase(bench);
	const drawn = bench.draw();
	answerEvery(
		drawn,
		picksV2,
		(shown) => (shown.startsWith("warm") ? 5 : 3),
		(shown) => (shown.startsWith("warm") ? "yes" : "no"),
	);
	const [tone, facts, warm, length] = bench.verdicts(drawn);
	expect(tone?.answered).toEqual({ count: 12, of: 12 });
	expect(tone?.standing).toBe("better");
	expect(tone?.winRate?.value).toBe(1);
	// 6 of 6 at 95 %: t(5) 2.571 over 6, as a rate
	expect(tone?.winRate?.low).toBeCloseTo(1 - 2.571 / 12, 3);
	expect(tone?.guardrail).toBe("no drop seen");
	expect(tone?.deltas).toHaveLength(6);
	expect(facts?.difference?.value).toBe(2);
	expect(facts?.standing).toBe("better");
	// the variance floored at 1² / 6, t(5) 2.571 → ±0.4285
	expect(facts?.difference?.low).toBeCloseTo(2 - 2.571 / 6, 3);
	expect(facts?.threshold).toEqual({ a: "below bar", b: "meets" });
	expect(warm?.sides).toEqual({ a: 0, b: 1 });
	expect(warm?.difference?.value).toBe(1);
	expect(warm?.standing).toBe("better");
	// "plain cN" is 2 words, "warm reply cN" 3: both pass
	expect(length?.sides).toEqual({ a: 1, b: 1 });
	expect(length?.standing).toBe("no clear difference");
	// one drawn before this interval reads as it was shown: Wilson 6 of 6 at 95 %, told apart from one read today
	const { records } = bench;
	const { setup } = drawn;
	const [older] = verdictsOf(
		{ ...setup, winRateBy: undefined },
		records.comparisons.judgements(1),
	);
	expect(older?.winRate?.low).toBeCloseTo(0.6097, 3);
	records.comparisons.add(1, () => ({
		...setup,
		winRateBy: undefined,
		threads: undefined,
	}));
	records.comparisons.judged(2, records.comparisons.judgements(1));
	const shown = (address: string) =>
		showComparisonAnswer({ records } as never, address).text;
	expect(shown("compare:2")).toContain("v2 better by older rules");
	expect(shown("compare:1")).not.toContain("older rules");
	expect(shown("compare:1/p1")).toContain("tone · a shown first: v2 · stub");
	const [row] = pairRowsOf(records, drawn);
	expect(row?.readings).toEqual([
		{ reading: "tone", criterion: "tone", grader: "pairwise", bShare: 1 },
		{ reading: "facts", criterion: "facts", grader: "single", a: 3, b: 5 },
		{ reading: "warm", criterion: "warm", grader: "yes or no", a: 0, b: 1 },
		{
			reading: "length",
			criterion: "length",
			grader: "programmatic",
			a: 1,
			b: 1,
		},
	]);
});

test("worse on every case breaches what must not worsen; a judge that picks by place contradicts itself on every pair", () => {
	const bench = benchWith([pairwise]);
	withEveryCase(bench);
	const drawn = bench.draw();
	answerEvery(drawn, (first) => (first === "a" ? "A" : "B"));
	const [tone] = bench.verdicts(drawn);
	expect(tone?.standing).toBe("worse");
	expect(tone?.guardrail).toBe("breached");
	expect(tone?.deltas.map((each) => each.delta)).toEqual(CASES.map(() => -1));
	const other = benchWith([pairwise]);
	withEveryCase(other);
	const byPlace = other.draw();
	answerEvery(byPlace, () => "A");
	other.verdicts(byPlace);
	const rows = pairRowsOf(other.records, byPlace);
	expect(rows).toHaveLength(6);
	expect(rows.every((row) => row.readings[0]?.ordersDisagree)).toBe(true);
	expect(rows[0]?.readings[0]?.bShare).toBe(0.5);
});

test("the original against itself: a pair the other way round, a grade and an answer asked twice; a yes and a no never agree", () => {
	const bench = benchWith(
		[pairwise, single, yesOrNo, words],
		["c1", "c2", "c3"],
	);
	for (const name of ["c1", "c2", "c3"])
		for (const k of [1, 2])
			bench.add(
				sampleOf(`exp:1/${name}/original/${k}`, { draft: `text ${name} ${k}` }),
			);
	const drawn = bench.draw("original", "original");
	expect(namesIn(drawn)).toContain("single-facts-1-again.txt");
	answerEvery(
		drawn,
		() => "A",
		(shown) => (shown.endsWith("1") ? 4 : 3),
		// the first time yes, the second no
		(_, path) => (path.includes("again") ? "no" : "yes"),
	);
	const [tone, facts, warm, length] = bench.verdicts(drawn);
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
	expect(warm?.selfCheck).toMatchObject({
		agreement: { count: 0, of: 6 },
		state: "fails",
	});
	expect(length?.selfCheck?.state).toBe("unmeasured");
});

test("drawn again in place until a judge answers it; after that new samples make another, and its answers stay", () => {
	const bench = benchWith([pairwise]);
	withEveryCase(bench);
	const first = bench.draw();
	expect(bench.draw()).toEqual(first);
	bench.add(sampleOf("exp:1/c1/original/2", { draft: "plain again" }));
	bench.add(sampleOf("exp:1/c1/v2/2", { draft: "warm again" }));
	const redrawn = bench.draw();
	expect(redrawn.n).toBe(first.n);
	expect(redrawn.setup.pairs).toHaveLength(7);
	const [file] = redrawn.setup.files;
	writeFileSync(file?.answers ?? "", '{"pair":"p-00000000","pick":"A"}\n');
	bench.add(sampleOf("exp:1/c1/original/3", { draft: "plain third" }));
	bench.add(sampleOf("exp:1/c1/v2/3", { draft: "warm third" }));
	const next = bench.draw();
	expect(next.n).toBe(first.n + 1);
	expect(next.setup.pairs).toHaveLength(8);
	expect(readFileSync(file?.answers ?? "", "utf8")).toContain("p-00000000");
	expect(existsSync(file?.path ?? "")).toBe(true);
});

test("a question changed asks about itself alone: what judges answered on the same pairs by the same question is kept", () => {
	const bench = benchWith([pairwise, single]);
	withEveryCase(bench);
	const drawn = bench.draw();
	answerEvery(drawn, picksV2, (shown) => (shown.startsWith("warm") ? 5 : 3));
	expect(bench.verdicts(drawn)[0]?.standing).toBe("better");
	const reworded = { ...single, asks: "Is every figure backed?" };
	const again = bench.draw("original", "v2", {
		criteria: [pairwise, reworded],
		rubric: 2,
	});
	expect(again.n).toBe(drawn.n + 1);
	const waiting = Compare.waitingFiles(bench.records, again);
	expect(waiting.map(({ path }) => path.split(/[\\/]/).at(-1))).toEqual([
		"single-facts-1.txt",
	]);
	const [tone, facts] = bench.verdicts(again);
	expect(tone?.standing).toBe("better");
	expect(facts?.standing).toBe("not judged yet");
	// the stored one still reads as it was judged
	expect(Compare.stateOf(bench.records, drawn.n)?.verdicts[1]?.standing).toBe(
		"better",
	);
});

test("what cases can settle: two that agree settle nothing, five are too few, six wins read better, every pair alike is tied", () => {
	const standingOn = (count: number) => {
		const bench = benchWith([pairwise], CASES.slice(0, count));
		withEveryCase(bench);
		const drawn = bench.draw();
		answerEvery(drawn, picksV2);
		return bench.verdicts(drawn)[0];
	};
	const two = standingOn(2);
	expect(two?.standing).toBe("too few cases");
	expect(two?.winRate).toMatchObject({ value: 1, low: 0 });
	expect(standingOn(5)).toMatchObject({ standing: "too few cases", needed: 6 });
	expect(standingOn(6)?.standing).toBe("better");
	const alike = benchWith([pairwise]);
	withEveryCase(alike, (name) => `plain ${name}`);
	const drawn = alike.draw();
	expect(drawn.setup.files).toEqual([]);
	const [tied] = alike.verdicts(drawn);
	expect(tied).toMatchObject({ identical: 6, standing: "tied" });
	expect(tied?.winRate).toBeUndefined();
});

test("a case a version has no sample of, or fewer than asked, is said with the comparison", () => {
	const bench = benchWith([words]);
	withEveryCase(bench);
	const more = { replays: 2, cases: { tuning: [...CASES, "c7"], test: [] } };
	const { n } = bench.draw("original", "v2", more);
	expect(Compare.stateOf(bench.records, n)?.missing).toEqual(
		["original", "v2"].map((version) => ({
			who: version,
			cases: ["c7"],
			short: CASES,
			of: 7,
		})),
	);
});

test("references change what checks answer, never what a judge reads", () => {
	const bench = benchWith([
		pairwise,
		{ ...words, name: "holds", check: "holds" },
	]);
	const checks = join(bench.records.project.recordsFolder, "checks");
	mkdirSync(checks, { recursive: true });
	writeFileSync(
		join(checks, "holds.mjs"),
		`export const nodes = ["draft"];\nexport default ({ nodes, reference }) => ({ right: Number(nodes[0].output.includes(reference)), of: 1 });`,
	);
	withEveryCase(bench);
	const references = (word: string) => ({
		references: Object.fromEntries(CASES.map((name) => [name, word])),
	});
	const drawn = bench.draw("original", "v2", references("warm"));
	answerEvery(drawn, picksV2);
	expect(bench.verdicts(drawn)[1]).toMatchObject({
		sides: { a: 0, b: 1 },
		standing: "better",
	});
	const again = bench.draw("original", "v2", references("plain"));
	expect(Compare.waitingFiles(bench.records, again)).toEqual([]);
	expect(bench.verdicts(again)[1]).toMatchObject({
		sides: { a: 1, b: 0 },
		standing: "worse",
	});
	expect(readFileSync(drawn.setup.files[0]?.path ?? "", "utf8")).not.toContain(
		"reference",
	);
});
