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
import type {
	ComparisonState,
	RubricCriterion,
	StoreLine,
} from "@graph-bench/contracts";
import { roundStandingWordOf } from "@graph-bench/contracts";
import { selfCommand } from "../lib/self-command";
import { type ComparisonRecord, Records, type SampleRecord } from "../records";
import { marksOf } from "./checks";
import type { JudgedExperiment } from "./comparison-for";
import { showComparisonAnswer } from "./comparison-show";
import { comparisonLines } from "./comparison-state";
import { Compare, readTextsOf, shareOf } from "./index";
import { JUDGE_FILE_MOST_BYTES, judgeFilePartsOn } from "./judge-files";
import { pairRowsOf } from "./pair-answers";
import { samplesRead } from "./sample-reading";
import { storeViewOf } from "./store-view";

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
		if (file.reused || existsSync(file.answers)) continue;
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
						read: "whole",
						why: "stub",
						pick: pick(firstOf.get(pair) as "a" | "b"),
					}))
				: [...text.matchAll(/^(r-[0-9a-f]{8})\n {2}output:\n {4}(.*)$/gm)].map(
						([, reply, shown = ""]) => ({
							reply,
							read: "whole",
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
	guardrail: true,
};
const single: RubricCriterion = {
	name: "facts",
	asks: "Is every fact backed?",
	grader: "single",
	nodes: ["draft"],
	scale: ["none", "few", "half", "most", "all"],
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
	expect(samplesRead([two], ["draft", "review"], scripts).get(two.id)).toBe(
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
	const markOf = (name: string, nodes: string[], references = {}) =>
		marksOf([sample], name, nodes, { ...scripts, references }).marks.get(
			sample.id,
		);
	expect(markOf("every 3", ["draft"])).toEqual({
		value: 1,
		why: "plan,draft,review",
	});
	expect(markOf("pair", ["plan"])).toEqual({ value: 1 });
	expect(markOf("words 2-3", ["draft"])).toEqual({
		value: 1,
		why: "3 words, 2-3 asked",
	});
	expect(markOf("words 1", ["review"])).toEqual({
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

test("pairs both ways round with the win rate's interval and each case's difference; grades; a yes or no; a check", () => {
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
	expect(warm?.sides).toEqual({ a: 0, b: 1 });
	expect(warm?.difference?.value).toBe(1);
	expect(warm?.standing).toBe("better");
	// "plain cN" is 2 words, "warm reply cN" 3: both pass
	expect(length?.sides).toEqual({ a: 1, b: 1 });
	expect(length?.standing).toBe("no clear difference");
	const { records } = bench;
	const shown = (address: string) =>
		showComparisonAnswer({ records } as never, address).text;
	expect(shown("compare:1")).toContain("tone (pairwise, draft): v2 better");
	expect(shown("compare:1/p1")).toContain("tone · a shown first: v2 · stub");
	const [row] = pairRowsOf(records, drawn);
	expect(row?.readings).toEqual([
		{
			reading: "tone",
			grader: "pairwise",
			bShare: 1,
			orders: { bFirst: 1, bSecond: 1 },
		},
		{ reading: "facts", grader: "single", a: 3, b: 5 },
		{ reading: "warm", grader: "yes or no", a: 0, b: 1 },
		{
			reading: "length",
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
	// T146: each order's pick, the first slot's every time
	expect(rows[0]?.readings[0]?.orders).toEqual({ bFirst: 1, bSecond: 0 });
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

test("T99: a redraw keeps none of the old draw's own answers, a failed sample's among them: the new draw's alone count", () => {
	const bench = benchWith([pairwise]);
	withEveryCase(bench);
	const first = bench.draw();
	const old = (from: string) => ({
		from,
		item: `old-${from}`,
		reading: "tone",
		value: 0,
		why: "the old draw's",
	});
	bench.records.comparisons.judged(first.n, [
		old("failed"),
		old("settled"),
		old("checks"),
	]);
	bench.add(sampleOf("exp:1/c1/original/2", { draft: "plain again" }));
	bench.add(sampleOf("exp:1/c1/v2/2", { draft: "warm again" }));
	const redrawn = bench.draw();
	expect(redrawn.n).toBe(first.n);
	expect(
		bench.records.comparisons
			.judgements(redrawn.n)
			.filter(({ item }) => item.startsWith("old-")),
	).toEqual([]);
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

test("the looks at what is held back: how many there are, how many are taken and left, and by which experiment's finish", () => {
	const said = (heldBack: number, looksTakenBy: number[]) =>
		Compare.settlesText({
			workedOn: 12,
			heldBack,
			looksTakenBy,
			canWin: false,
		}).split(" · ")[1];
	expect(said(6, [])).toBe("6 conversations held back: one confirmation");
	expect(said(6, [3])).toBe(
		"6 conversations held back: one confirmation, taken by exp:3's finish: none left",
	);
	expect(said(8, [3])).toBe(
		"8 conversations held back: 3 confirmations, 1 taken by exp:3's finish: 2 left",
	);
	expect(said(8, [3, 2, 3, 4])).toBe(
		"8 conversations held back: 3 confirmations, 3 taken by exp:2's finish, exp:3's finish, exp:4's finish: none left",
	);
});

test("how many versions a few conversations are enough for, and what the next one needs", () => {
	const said = (conversations: number, tried = 0) =>
		Compare.fewText({ conversations, more: 3, tried }).split(
			/, and confirming|\. From/,
		)[0];
	expect([6, 7, 8, 9, 10, 11].map((each) => said(each))).toEqual([
		"6 conversations, none held back: enough for one version; a second needs 7",
		"7 conversations, none held back: enough for 3 versions; a 4th needs 8 conversations",
		"8 conversations, none held back: enough for 6 versions; a 7th needs 9 conversations",
		"9 conversations, none held back: enough for 12 versions; a 13th needs 10 conversations",
		"10 conversations, none held back: enough for 25 versions; a 26th needs 11 conversations",
		"11 conversations, none held back: enough for 51 versions; a 52nd needs 12 conversations",
	]);
	expect(said(10, 2)).toBe(
		"10 conversations, none held back: enough for 25 versions; 2 were tried",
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

/** A text of about `bytes`, in lines a judge's reader keeps whole. */
const textOf = (word: string, bytes: number) =>
	Array.from({ length: Math.ceil(bytes / 100) }, (_, at) =>
		`${word} ${at} `.padEnd(99, "x"),
	).join("\n");

/** Every file of a comparison as written: each part, by path. */
const writtenParts = ({ setup }: ComparisonRecord) =>
	setup.files.flatMap((file) =>
		judgeFilePartsOn(file.path).map((path) => ({
			path,
			text: readFileSync(path, "utf8"),
		})),
	);

test("T49: a 3 MB set of outputs is handed out in files a judge reads whole, as many pairs as fit, every pair in one", () => {
	const cases = Array.from({ length: 125 }, (_, at) => `c${at}`);
	const bench = benchWith([pairwise], cases);
	for (const name of cases) {
		bench.add(
			sampleOf(`exp:1/${name}/original/1`, {
				draft: textOf(`plain-${name}`, 12_000),
			}),
		);
		bench.add(
			sampleOf(`exp:1/${name}/v2/1`, { draft: textOf(`warm-${name}`, 12_000) }),
		);
	}
	const drawn = bench.draw();
	const written = writtenParts(drawn);
	expect(
		written.reduce((sum, { text }) => sum + text.length, 0),
	).toBeGreaterThan(3_000_000);
	for (const { text } of written)
		expect(Buffer.byteLength(text)).toBeLessThanOrEqual(JUDGE_FILE_MOST_BYTES);
	expect(written.some(({ path }) => path.includes(".part-"))).toBe(false);
	const perFile = drawn.setup.files.map((file) => file.items.length);
	expect(Math.max(...perFile)).toBe(3);
	expect(Math.min(...perFile)).toBeGreaterThanOrEqual(1);
	expect(perFile.reduce((sum, n) => sum + n, 0)).toBe(2 * cases.length);
	expect(written[0]?.text.split("\n")[0]).toContain('"read":"whole"');
});

test("T49: a 200 kB pair is split into numbered parts, all named in the first, each read whole", () => {
	const bench = benchWith([pairwise], ["c1"]);
	bench.add(
		sampleOf("exp:1/c1/original/1", { draft: textOf("plain", 100_000) }),
	);
	bench.add(sampleOf("exp:1/c1/v2/1", { draft: textOf("warm", 100_000) }));
	const drawn = bench.draw();
	const [file] = drawn.setup.files;
	const parts = judgeFilePartsOn(file?.path ?? "");
	expect(parts.length).toBe(3);
	const texts = parts.map((path) => readFileSync(path, "utf8"));
	for (const text of texts)
		expect(Buffer.byteLength(text)).toBeLessThanOrEqual(JUDGE_FILE_MOST_BYTES);
	expect(texts[0]).toContain("This file comes in 3 parts");
	for (const path of parts) expect(texts[0]).toContain(path);
	expect(texts[2]).toContain("part 3 of 3");
	const whole = texts.join("\n");
	expect(whole).toContain("plain 999 ");
	expect(whole).toContain("warm 999 ");
	expect(whole).toContain(file?.items[0]?.id ?? "?");
});

test("T49: an answer read partly is not counted; its item is handed out again in a smaller file, counted once read whole", () => {
	const bench = benchWith([pairwise]);
	withEveryCase(bench);
	const drawn = bench.draw();
	const [file] = drawn.setup.files;
	if (file?.grader !== "pairwise") throw new Error("no pairwise file");
	const [partly, ...rest] = file.items;
	writeFileSync(
		file.answers,
		[
			{ pair: partly?.id, read: "partial", why: "stub", pick: "A" },
			...rest.map(({ id }) => ({
				pair: id,
				read: "whole",
				why: "stub",
				pick: "A",
			})),
		]
			.map((each) => JSON.stringify(each))
			.join("\n"),
	);
	Compare.readJudgesNow(bench.records);
	const state = Compare.stateOf(bench.records, drawn.n);
	expect(state?.handedSmaller).toBe(1);
	const smaller = state?.files.find((each) => each.path.includes("-smaller-1"));
	expect(smaller).toMatchObject({ items: 1, answered: 0 });
	expect(state?.files.find((each) => each.path === file.path)).toMatchObject({
		items: rest.length,
		answered: rest.length,
	});
	// W-15: the page reads every judgment in from this alone: those in, of every item its files ask, the smaller one's too
	expect(state?.judgments).toEqual({
		done: rest.length,
		of: (state?.files ?? []).reduce((sum, each) => sum + each.items, 0),
	});
	expect(state?.judgments.done).toBeLessThan(state?.judgments.of ?? 0);
	const record = bench.records.comparisons.get(drawn.n);
	const moved = record?.setup.files.find((each) => each.path === smaller?.path);
	if (moved?.grader !== "pairwise") throw new Error("no smaller file");
	expect(moved.items[0]).toMatchObject({
		pair: partly?.pair,
		first: partly?.first,
	});
	const text = readFileSync(moved.path, "utf8");
	expect(text).toContain(moved.items[0]?.id ?? "?");
	expect(text.match(/^p-[0-9a-f]{8}$/gm)).toHaveLength(1);
	writeFileSync(
		moved.answers,
		JSON.stringify({
			pair: moved.items[0]?.id,
			read: "whole",
			why: "stub",
			pick: "B",
		}),
	);
	const [tone] = bench.verdicts(drawn);
	// the first order's file whole: its five, and the one moved
	expect(tone?.answered.count).toBe(file.items.length);
	expect(
		comparisonLines(
			Compare.stateOf(bench.records, drawn.n) as ComparisonState,
		).join("\n"),
	).toContain(
		"1 answer read partly: handed out again smaller; only whole reads are counted",
	);
});

test("T97 #6: a smaller hand-out keeps the pair's store read before its outputs", () => {
	const bench = benchWith([pairwise], ["c1"]);
	const read = {
		type: "store",
		entry: "e1",
		node: "draft",
		step: 1,
		seq: 1,
		op: "get",
		namespace: ["cv"],
		key: "u1",
		result: { namespace: ["cv"], key: "u1", value: { text: "Rust" } },
	} as StoreLine;
	const store = storeViewOf(
		{
			namespaces: [["cv"]],
			items: [{ namespace: ["cv"], key: "u1", value: { text: "Rust" } }],
		},
		[read],
	);
	for (const [version, draft] of [
		["original", "plain"],
		["v2", "warm"],
	])
		bench.add({
			...sampleOf(`exp:1/c1/${version}/1`, { draft }),
			store,
		});
	const drawn = bench.draw();
	const [file] = drawn.setup.files;
	writeFileSync(
		file?.answers ?? "",
		JSON.stringify({
			pair: file?.items[0]?.id,
			read: "partial",
			why: "stub",
			pick: "A",
		}),
	);
	Compare.readJudgesNow(bench.records);
	const moved = bench.records.comparisons
		.get(drawn.n)
		?.setup.files.find((each) => each.smaller === 1);
	const text = readFileSync(moved?.path ?? "", "utf8");
	expect(text.match(/### store read/g)).toHaveLength(1);
	expect(text).toContain('["cv"] "u1": {"text":"Rust"}');
	expect(text.indexOf("store read")).toBeLessThan(text.indexOf("output A:"));
});

test("T49: an item still read partly after the last smaller hand-out is never counted, and said with the read: to name", () => {
	const bench = benchWith([pairwise]);
	withEveryCase(bench);
	const drawn = bench.draw();
	const answerPartly = (path: string) => {
		const record = bench.records.comparisons.get(drawn.n);
		const file = record?.setup.files.find((each) => each.path === path);
		const [item] = file?.items ?? [];
		writeFileSync(
			file?.answers ?? "",
			JSON.stringify({
				pair: item?.id,
				read: "partial",
				why: "long",
				pick: "A",
			}),
		);
		Compare.readJudgesNow(bench.records);
	};
	let path = drawn.setup.files[0]?.path ?? "";
	for (const round of [1, 2, 3]) {
		answerPartly(path);
		path = path.replace(/\.txt$/, `-smaller-${round}.txt`);
		expect(existsSync(path)).toBe(true);
	}
	answerPartly(path);
	const state = Compare.stateOf(bench.records, drawn.n);
	expect(state?.unreadWhole).toHaveLength(1);
	expect(state?.files.find((each) => each.path === path)).toMatchObject({
		items: 0,
	});
	const [tone] = bench.verdicts(drawn);
	expect(tone?.answered.of).toBe(11);
	expect(comparisonLines(state as ComparisonState).join("\n")).toContain(
		`1 item couldn't be read whole: not counted (tone: ${state?.unreadWhole?.[0]?.case}); name a read: for "tone"`,
	);
});

/** The judgments not counted now, all questions together. */
const judgmentsNotCounted = (
	...of: Parameters<typeof Compare.notCountedNow>
): number =>
	Compare.notCountedNow(...of).reduce((sum, { asked }) => sum + asked, 0);

test("T49 item 5: a comparison judged before whole reads is drawn again on its samples, no earlier judging of them; its answers kept", () => {
	const bench = benchWith([pairwise]);
	withEveryCase(bench);
	const first = bench.draw();
	answerEvery(first, picksV2);
	bench.verdicts(first);
	const judged = bench.records.comparisons
		.judgements(first.n)
		.filter((each) => each.from.endsWith(".jsonl")).length;
	expect(judged).toBe(12);
	// as drawn before T49
	const { wholeReads: _, ...before } = first.setup;
	bench.records.comparisons.refiled(first.n, before);
	expect(
		judgmentsNotCounted(bench, bench.experiment, {
			a: "original",
			b: "v2",
		}),
	).toBe(12);
	const again = bench.draw();
	expect(again.n).toBe(first.n + 1);
	expect(again.setup.wholeReads).toBe(true);
	expect(again.setup.judging).toBeUndefined();
	expect(bench.records.comparisons.judgements(first.n)).toHaveLength(judged);
	expect(
		judgmentsNotCounted(bench, bench.experiment, {
			a: "original",
			b: "v2",
		}),
	).toBe(0);
	expect(bench.draw().n).toBe(again.n);
});

test("T55: judgments drawn through another reading than now are not counted: drawn again, asked again on the same samples", () => {
	const bench = benchWith([pairwise]);
	withEveryCase(bench);
	mkdirSync(join(bench.records.project.recordsFolder, "readers"));
	writeFileSync(
		join(bench.records.project.recordsFolder, "readers", "own.mjs"),
		'export default ({ nodes: [{ output }] }) => "read: " + output;',
	);
	const first = bench.draw();
	answerEvery(first, picksV2);
	bench.verdicts(first);
	const read = { criteria: [{ ...pairwise, reader: "own" }] };
	const of = { a: "original", b: "v2" };
	const experiment = { ...bench.experiment, ...read };
	expect(judgmentsNotCounted(bench, experiment, of)).toBe(12);
	const again = bench.draw("original", "v2", read);
	expect(again.n).toBe(first.n + 1);
	expect(again.setup.criteria[0]?.reader).toBe("own");
	expect(
		again.setup.readTexts?.every(({ text }) => text.startsWith("read: ")),
	).toBe(true);
	expect(judgmentsNotCounted(bench, experiment, of)).toBe(0);
	// the setup, readable beside the hand-outs
	expect(
		readFileSync(join(again.setup.folder, "comparison.md"), "utf8"),
	).toContain(
		`# compare-${again.n}: original against v2, tuning cases, 6 pairs\n\n- tone (pairwise, nodes draft): read through the reader own`,
	);
});

/** T143: the judgments a draw now hands out again, of all it holds, by question. */
const reaskedNow = (...of: Parameters<typeof Compare.notCountedNow>) =>
	Compare.notCountedNow(...of).map(({ now, asked, of: all }) => ({
		question: now.name,
		asked,
		of: all,
	}));

/** The items a comparison's judges still have to answer. */
const leftToAnswer = (
	bench: ReturnType<typeof benchWith>,
	drawn: ComparisonRecord,
) =>
	Compare.waitingFiles(bench.records, drawn).reduce(
		(sum, { left }) => sum + left,
		0,
	);

/** A reader of the project's own, by a bare name, in the records folder. */
function ownReader(bench: ReturnType<typeof benchWith>, body: string) {
	const folder = join(bench.records.project.recordsFolder, "readers");
	mkdirSync(folder, { recursive: true });
	writeFileSync(
		join(folder, "own.mjs"),
		`export default ({ nodes: [{ output }] }) => ${body};`,
	);
}

/** Changes the outputs of v2 on c1 and c2 alone. */
const TWO_CHANGED =
	'output === "warm reply c1" || output === "warm reply c2" ? "changed " + output : output';

test("T143: a reader change that alters 2 outputs of 12 re-asks those 2 alone; the others keep their answers", () => {
	const bench = benchWith([{ ...single, reader: "own", program: "one" }]);
	withEveryCase(bench);
	ownReader(bench, "output");
	const first = bench.draw();
	answerEvery(first, picksV2, (shown) => (shown.startsWith("warm") ? 5 : 3));
	const [judged] = bench.verdicts(first);
	expect(judged?.standing).toBe("better");
	ownReader(bench, TWO_CHANGED);
	const changed = { criteria: [{ ...single, reader: "own", program: "two" }] };
	const of = { a: "original", b: "v2" };
	expect(reaskedNow(bench, { ...bench.experiment, ...changed }, of)).toEqual([
		{ question: "facts", asked: 2, of: 12 },
	]);
	const again = bench.draw("original", "v2", changed);
	expect(again.n).toBe(first.n + 1);
	expect(leftToAnswer(bench, again)).toBe(2);
	answerEvery(again, picksV2, (shown) => (shown.includes("warm") ? 5 : 3));
	// the grades kept are those given: the same per case
	expect(bench.verdicts(again)[0]).toMatchObject({
		answered: { count: 12, of: 12 },
		deltas: judged?.deltas,
	});
	expect(leftToAnswer(bench, again)).toBe(0);
});

test("T143: a pairwise question re-asks the pairs whose outputs changed, in both orders, and keeps the rest", () => {
	const bench = benchWith([{ ...pairwise, reader: "own", program: "one" }]);
	withEveryCase(bench);
	ownReader(bench, "output");
	const first = bench.draw();
	answerEvery(first, picksV2);
	const [judged] = bench.verdicts(first);
	expect(judged?.standing).toBe("better");
	ownReader(bench, TWO_CHANGED);
	const changed = {
		criteria: [{ ...pairwise, reader: "own", program: "two" }],
	};
	expect(
		reaskedNow(
			bench,
			{ ...bench.experiment, ...changed },
			{
				a: "original",
				b: "v2",
			},
		),
	).toEqual([{ question: "tone", asked: 4, of: 12 }]);
	const again = bench.draw("original", "v2", changed);
	expect(leftToAnswer(bench, again)).toBe(4);
	answerEvery(again, picksV2);
	// each kept pick read on the version it picked, whichever way round it was shown
	expect(bench.verdicts(again)[0]).toMatchObject({
		answered: { count: 12, of: 12 },
		deltas: judged?.deltas,
		winRate: { value: 1 },
	});
});

test("T143: identical hand-outs of another experiment are not shared; a reworded question re-asks all its outputs", () => {
	const bench = benchWith([single]);
	withEveryCase(bench);
	const first = bench.draw();
	answerEvery(first);
	bench.verdicts(first);
	const other = bench.draw("original", "v2", { n: 2 });
	expect(other.setup.experiment).toBe(2);
	expect(leftToAnswer(bench, other)).toBe(12);
	const reworded = {
		criteria: [{ ...single, asks: "Is every figure backed?" }],
		rubric: 2,
	};
	expect(
		reaskedNow(
			bench,
			{ ...bench.experiment, ...reworded },
			{
				a: "original",
				b: "v2",
			},
		),
	).toEqual([{ question: "facts", asked: 12, of: 12 }]);
	expect(leftToAnswer(bench, bench.draw("original", "v2", reworded))).toBe(12);
});

/** A comparison as drawn before T143: no item records its hand-out; `unrecorded` drops what such a draw may also lack. */
function asDrawnBeforeT143(
	bench: ReturnType<typeof benchWith>,
	{ n }: ComparisonRecord,
	unrecorded: readonly ("readTexts" | "storeReads")[] = [],
) {
	const { setup } = bench.records.comparisons.get(n) ?? {};
	if (!setup) throw new Error(`no compare-${n}`);
	const files = setup.files.map((file) => ({
		...file,
		items: file.items.map(({ handedOutAs: _, ...item }) => item),
	})) as typeof setup.files;
	const before = { ...setup, files };
	for (const each of unrecorded) delete before[each];
	bench.records.comparisons.refiled(n, before);
}

test("T143b: a single question drawn before T143, every input recorded, re-asks only the outputs a reader change altered", () => {
	const bench = benchWith([{ ...single, reader: "own", program: "one" }]);
	withEveryCase(bench);
	ownReader(bench, "output");
	const first = bench.draw();
	answerEvery(first, picksV2, (shown) => (shown.startsWith("warm") ? 5 : 3));
	const [judged] = bench.verdicts(first);
	asDrawnBeforeT143(bench, first);
	ownReader(bench, TWO_CHANGED);
	const changed = { criteria: [{ ...single, reader: "own", program: "two" }] };
	const of = { a: "original", b: "v2" };
	expect(reaskedNow(bench, { ...bench.experiment, ...changed }, of)).toEqual([
		{ question: "facts", asked: 2, of: 12 },
	]);
	const again = bench.draw("original", "v2", changed);
	expect(leftToAnswer(bench, again)).toBe(2);
	answerEvery(again, picksV2, (shown) => (shown.includes("warm") ? 5 : 3));
	expect(bench.verdicts(again)[0]).toMatchObject({
		answered: { count: 12, of: 12 },
		deltas: judged?.deltas,
	});
});

test("T143b: a pairwise question drawn before T143 re-asks only the pairs whose outputs changed, each kept pick on its version", () => {
	const bench = benchWith([pairwise]);
	withEveryCase(bench);
	const first = bench.draw();
	answerEvery(first, picksV2);
	const [judged] = bench.verdicts(first);
	asDrawnBeforeT143(bench, first);
	const changed = { criteria: [{ ...pairwise, reader: "own" }] };
	ownReader(bench, TWO_CHANGED);
	const of = { a: "original", b: "v2" };
	// a reader now: the outputs unchanged are shown alike, no store read either way (the samples hold none)
	expect(reaskedNow(bench, { ...bench.experiment, ...changed }, of)).toEqual([
		{ question: "tone", asked: 4, of: 12 },
	]);
	const again = bench.draw("original", "v2", changed);
	answerEvery(again, picksV2);
	expect(bench.verdicts(again)[0]).toMatchObject({
		answered: { count: 12, of: 12 },
		deltas: judged?.deltas,
		winRate: { value: 1 },
	});
});

test("T143b: drawn before T143 without the texts its judges read, nothing is reused: every output re-asked", () => {
	const bench = benchWith([{ ...single, reader: "own", program: "one" }]);
	withEveryCase(bench);
	ownReader(bench, "output");
	const first = bench.draw();
	answerEvery(first);
	bench.verdicts(first);
	asDrawnBeforeT143(bench, first, ["readTexts"]);
	const changed = { criteria: [{ ...single, reader: "own", program: "two" }] };
	expect(
		reaskedNow(
			bench,
			{ ...bench.experiment, ...changed },
			{ a: "original", b: "v2" },
		),
	).toEqual([{ question: "facts", asked: 12, of: 12 }]);
});

test("T143b: drawn before T143, a pair shown with its store read is reused only where the read was recorded", () => {
	const read = {
		type: "store",
		entry: "e1",
		node: "draft",
		step: 1,
		seq: 1,
		op: "get",
		namespace: ["cv"],
		key: "u1",
		result: { namespace: ["cv"], key: "u1", value: { text: "Rust" } },
	} as StoreLine;
	const store = storeViewOf(
		{
			namespaces: [["cv"]],
			items: [{ namespace: ["cv"], key: "u1", value: { text: "Rust" } }],
		},
		[read],
	);
	const of = { a: "original", b: "v2" };
	const reaskedWithout = (unrecorded: "storeReads"[]) => {
		const bench = benchWith([pairwise]);
		for (const name of bench.experiment.cases.tuning)
			for (const [version, draft] of [
				["original", `plain ${name}`],
				["v2", `warm reply ${name}`],
			])
				bench.add({
					...sampleOf(`exp:1/${name}/${version}/1`, { draft }),
					store,
				});
		const first = bench.draw();
		answerEvery(first, picksV2);
		bench.verdicts(first);
		asDrawnBeforeT143(bench, first, unrecorded);
		const criteria: RubricCriterion[] = [{ ...pairwise, program: "two" }];
		const rubric = { rubric: 2, criteria };
		return reaskedNow(bench, { ...bench.experiment, ...rubric }, of);
	};
	expect(reaskedWithout([])).toEqual([{ question: "tone", asked: 0, of: 12 }]);
	expect(reaskedWithout(["storeReads"])).toEqual([
		{ question: "tone", asked: 12, of: 12 },
	]);
});

/** sequential-testing §2.6–2.7: a round's waves on c1…c6, two replays a case; wave 0 the first replay of every case. */
function inWaves() {
	const bench = benchWith([pairwise]);
	bench.experiment.replays = 2;
	withEveryCase(bench);
	const replayed = (names: string[]) => {
		for (const name of names) {
			bench.add(
				sampleOf(`exp:1/${name}/original/2`, { draft: `plain ${name} 2` }),
			);
			bench.add(sampleOf(`exp:1/${name}/v2/2`, { draft: `warm ${name} 2` }));
		}
	};
	const drawWave = (
		k: number,
		counted: string[],
		more: Partial<JudgedExperiment> = {},
	) =>
		Compare.drawn(
			{ records: bench.records },
			{ ...bench.experiment, ...more },
			{
				a: "original",
				b: "v2",
				wave: { k, of: 3, complete: k === 3, counted },
			},
		);
	return { bench, replayed, drawWave };
}

test("SQ4: wave 1 keeps wave 0's answers; the bar stays the same for wave 1, wave 3 and a later round that only continues", () => {
	const { bench, replayed, drawWave } = inWaves();
	const quick = drawWave(0, CASES);
	expect(quick.setup.wave).toEqual({
		k: 0,
		of: 3,
		complete: false,
		counted: CASES,
	});
	answerEvery(quick, picksV2);
	bench.verdicts(quick);
	replayed(["c1", "c2"]);
	const first = drawWave(1, ["c1", "c2"]);
	expect(first.n).toBe(quick.n + 1);
	// only the new pairs go to judges, both orders: wave 0's answers carried
	expect(
		Compare.waitingFiles(bench.records, first).reduce(
			(sum, { left }) => sum + left,
			0,
		),
	).toBe(4);
	answerEvery(first, picksV2);
	bench.verdicts(first);
	// the round stops after wave 1; a later one continues it: waves 2 and 3
	replayed(["c3", "c4"]);
	const second = drawWave(2, ["c1", "c2", "c3", "c4"]);
	answerEvery(second, picksV2);
	bench.verdicts(second);
	replayed(["c5", "c6"]);
	const last = drawWave(3, CASES);
	for (const each of [quick, first, second, last]) {
		expect(each.setup.confidence).toBe(quick.setup.confidence);
		expect(each.setup.judging).toBeUndefined();
	}
	answerEvery(last, picksV2);
	expect(bench.verdicts(last)[0]?.standing).toBe("better");
});

test("SQ4: a stopped round judged again with new answers counts one judging, its waves together; a stopped version stays tried", () => {
	const { bench, replayed, drawWave } = inWaves();
	const quick = drawWave(0, CASES);
	answerEvery(quick, picksV2);
	bench.verdicts(quick);
	replayed(["c1", "c2"]);
	const first = drawWave(1, ["c1", "c2"]);
	answerEvery(first, picksV2);
	bench.verdicts(first);
	// the same question reworded under the same rubric: no answer carries
	const again = drawWave(1, ["c1", "c2"], {
		criteria: [{ ...pairwise, asks: "Which reads kinder?" }],
	});
	expect(again.n).toBe(first.n + 1);
	expect(again.setup.judging).toBe(2);
	expect(again.setup.confidence).toBeGreaterThan(first.setup.confidence);
	expect(again.setup.tried).toBe(first.setup.tried);
});

test("SQ4: a partial comparison reads its counted conversations alone, never better or worse: not a verdict, can't tell once stopped", () => {
	const { bench, replayed, drawWave } = inWaves();
	const quick = drawWave(0, CASES);
	answerEvery(quick, picksV2);
	const [all] = bench.verdicts(quick);
	expect(all).toMatchObject({
		partial: true,
		n: 6,
		standing: "no clear difference",
	});
	expect(all?.winRate?.low).toBeGreaterThan(0.5);
	expect(all && roundStandingWordOf(all)).toBe("not a verdict");
	expect(all && roundStandingWordOf(all, { why: "futility" })).toBe(
		"can't tell",
	);
	replayed(["c1", "c2"]);
	const first = drawWave(1, ["c1", "c2"]);
	// nothing of wave 1 answered yet: no conversation of it counted
	expect(Compare.stateOf(bench.records, first.n)?.wave?.counted).toEqual([]);
	answerEvery(first, picksV2);
	const [two] = bench.verdicts(first);
	expect(Compare.stateOf(bench.records, first.n)?.wave).toEqual({
		k: 1,
		of: 3,
		complete: false,
		counted: ["c1", "c2"],
	});
	expect(two).toMatchObject({ partial: true, n: 2, standing: "too few cases" });
	expect(two?.winRate).toBeUndefined();
	expect(two && roundStandingWordOf(two)).toBe("can't tell");
});
