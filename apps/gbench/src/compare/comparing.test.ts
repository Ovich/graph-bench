// A comparison on a step's samples: readers and checks, a judge's file, pairs shown both ways round, grades and answers on
// each output alone, shares and references, what two versions' cases settle, and what an edit of the questions keeps.
// Judges are stood in for by writing their answer files: no model, $0.
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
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
import { selfCommand } from "../lib/self-command";
import {
	type ComparisonRecord,
	LINE_MARKS,
	Records,
	type SampleRecord,
} from "../records";
import { marksOf } from "./checks";
import type { JudgedExperiment } from "./comparison-for";
import { showComparisonAnswer } from "./comparison-show";
import { Compare, readTextsOf, shareOf } from "./index";
import { JUDGE_FILE_MOST_BYTES, judgeFilePartsOn } from "./judge-files";
import { comparisonLines } from "./reading/comparison-state";
import { pairRowsOf } from "./reading/pair-answers";
import { samplesRead } from "./reading/sample-reading";
import { storeViewOf } from "./reading/store-view";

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

/** The judge files handed to the panel, as a line's are: an answer beside any other is not counted. */
function handed(records: Records, { setup }: ComparisonRecord) {
	const before = JSON.parse(records.meta.get(LINE_MARKS.handedOut) || "[]");
	records.meta.set(
		LINE_MARKS.handedOut,
		JSON.stringify([
			...new Map([
				...before,
				...setup.files.map(({ path }) => [path, { at: 0, times: 1 }]),
			]),
		]),
	);
}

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
		askedOn: () => new Map(cases.map((name) => [name, 1])),
		samplesOf: (version) => samples.filter((each) => each.version === version),
	};
	return {
		records,
		experiment,
		cases,
		add: (sample: SampleRecord) => {
			samples.push(sample);
			records.samples.add(sample);
		},
		/** The comparison as the samples and the questions are now. */
		draw: (a = "original", b = "v2", more: Partial<JudgedExperiment> = {}) => {
			const drawn = Compare.drawn(
				{ records },
				{ ...experiment, ...more },
				{ a, b },
			);
			handed(records, drawn);
			return drawn;
		},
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
	for (const name of bench.cases) {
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

/** The project's readers, each its file's text. */
function writeReaders(recordsFolder: string, readers: Record<string, string>) {
	mkdirSync(join(recordsFolder, "readers"));
	for (const [name, text] of Object.entries(readers))
		writeFileSync(join(recordsFolder, "readers", `${name}.mjs`), text);
}

test("a reader says its text is Markdown or JSON: its judges read the Markdown as written and the JSON printed, each kept with what it is; one that says nothing is plain, whatever it looks like", () => {
	const looks = '"# To " + sources.question + "\\n\\n- **" + output + "**"';
	const given = "({ nodes: [{ output }], sources })";
	const criteria = ["plain", "noted", "field"].map((reader) => ({
		...yesOrNo,
		name: `warm ${reader}`,
		reader,
	}));
	const bench = benchWith(criteria, ["c1"]);
	withEveryCase(bench);
	writeReaders(bench.records.project.recordsFolder, {
		plain: `export default ${given} => ${looks};`,
		noted: `export default ${given} => ({ markdown: ${looks} });`,
		field: `export default ${given} => ({ json: { said: output, days: [1, 2] } });`,
	});
	const { setup } = bench.draw();
	const written = "# To how many?\n\n- **plain c1**";
	const printed = JSON.stringify({ said: "plain c1", days: [1, 2] }, null, 2);
	expect(readTextsOf(setup, "exp:1/c1/original/1")).toEqual([
		{ readings: ["warm plain"], text: written },
		{ readings: ["warm noted"], text: written, form: "markdown" },
		{ readings: ["warm field"], text: printed, form: "json" },
	]);
	const shownTo = (reader: string) => {
		const file = setup.files.find(
			({ reading }) => reading === `warm ${reader}`,
		);
		return readFileSync(file?.path ?? "", "utf8").replaceAll("\n    ", "\n");
	};
	for (const reader of ["plain", "noted"])
		expect(shownTo(reader)).toContain(`output:\n${written}\n`);
	expect(shownTo("field")).toContain(`output:\n${printed}\n`);
	expect(shownTo("noted")).not.toContain("markdown");
});

test("the same text, plain and as JSON, stays two", () => {
	const bench = benchWith(
		["plain", "field"].map((reader) => ({
			...yesOrNo,
			name: `warm ${reader}`,
			reader,
		})),
		["c1"],
	);
	withEveryCase(bench);
	writeReaders(bench.records.project.recordsFolder, {
		plain:
			"export default ({ nodes: [{ output }] }) => JSON.stringify(output);",
		field: "export default ({ nodes: [{ output }] }) => ({ json: output });",
	});
	expect(readTextsOf(bench.draw().setup, "exp:1/c1/original/1")).toEqual([
		{ readings: ["warm plain"], text: '"plain c1"' },
		{ readings: ["warm field"], text: '"plain c1"', form: "json" },
	]);
});

test("a reader's answer that is none of what a reader gives leaves the output out, and says what one gives", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-readers-"));
	const answers = [
		"3",
		"{ html: '<b>hi</b>' }",
		"{ markdown: 3 }",
		"{ markdown: 'hi', json: 'hi' }",
	];
	writeReaders(
		home,
		Object.fromEntries(
			answers.map((answer, at) => [
				`r${at}`,
				`export default () => (${answer});`,
			]),
		),
	);
	const one = sampleOf("s/c/v/1", { draft: "hi" });
	const said = answers.map((_, at) =>
		samplesRead([one], ["draft"], {
			recordsFolder: home,
			self: selfCommand(),
			name: `r${at}`,
		}).get(one.id),
	);
	expect(said).toEqual(
		[
			"3",
			'{"html":"<b>hi</b>"}',
			'{"markdown":3}',
			'{"markdown":"hi","json":"hi"}',
		].map((answer, at) => ({
			leftOut: `reader r${at} answered ${answer}, expected a text, { markdown: "…" }, { json: <value> } or { leftOut: "<why>" }`,
		})),
	);
});

test("an answer JSON can't hold leaves out its own case alone, with why, and the others are read at once; a check's too", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-unprinted-"));
	const answers: Record<string, [answer: string, why: string]> = {
		big: ["{ json: { n: 1n } }", "BigInt"],
		around: ["{ json: around }", "cyclic"],
		text: ["1n", "BigInt"],
		share: ["{ json: { share: 0 / 0 } }", "its json holds NaN"],
		most: ["{ json: [Infinity] }", "its json holds Infinity"],
		none: ["{ json: output.nope }", "its json is undefined"],
		unnoted: ["{ markdown: output.nope }", "its markdown is undefined"],
	};
	const fileOf = (answer: string, other: string) =>
		`const around = {}; around.around = around;
		export default ({ nodes: [{ output }] }) => output === "odd" ? (${answer}) : (${other});`;
	writeReaders(
		home,
		Object.fromEntries(
			Object.entries(answers).map(([name, [answer]]) => [
				name,
				fileOf(answer, "{ json: output }"),
			]),
		),
	);
	mkdirSync(join(home, "checks"));
	writeFileSync(
		join(home, "checks", "big.mjs"),
		fileOf("{ pass: true, why: 1n }", "{ pass: true }"),
	);
	const [odd, fine] = [
		sampleOf("s/c1/v/1", { draft: "odd" }),
		sampleOf("s/c2/v/1", { draft: "fine" }),
	];
	const places = { recordsFolder: home, self: selfCommand() };
	const started = performance.now();
	for (const [name, [, why]] of Object.entries(answers)) {
		const read = samplesRead([odd, fine], ["draft"], { ...places, name });
		expect(read.get(fine.id)).toBe('"fine"');
		const { leftOut } = read.get(odd.id) as { leftOut: string };
		expect(leftOut).toStartWith(`reader ${name} throws: `);
		expect(leftOut).toContain(why);
	}
	const { marks } = marksOf([odd, fine], "big", ["draft"], places);
	expect(marks.get(fine.id)).toEqual({ value: 1 });
	expect(marks.get(odd.id)).toMatch(/^big throws: .*BigInt/);
	expect(performance.now() - started).toBeLessThan(10_000);
}, 60_000);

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

/** Two judges, one an order, the first answered alone: what the pairwise question then counts. */
function firstOrderIn(pick: (first: "a" | "b") => string) {
	const bench = benchWith([pairwise, yesOrNo, words]);
	withEveryCase(bench);
	const drawn = bench.draw();
	const [firstOrder, secondOrder] = drawn.setup.files.filter(
		({ reading }) => reading === "tone",
	);
	if (!firstOrder || !secondOrder) throw new Error("no two orders drawn");
	const withFiles = (files: ComparisonRecord["setup"]["files"]) => ({
		...drawn,
		setup: { ...drawn.setup, files },
	});
	const { meta } = bench.records;
	return {
		tone: () => bench.verdicts(drawn).find(({ reading }) => reading === "tone"),
		others: () =>
			bench.verdicts(drawn).filter(({ reading }) => reading !== "tone"),
		firstAnswers: () => answerEvery(withFiles([firstOrder]), pick),
		allAnswer: () => answerEvery(drawn, pick),
		/** The line at work asks the judges of these comparisons. */
		lineJudges: (...comparisons: number[]) =>
			meta.set(LINE_MARKS.judgedFor, JSON.stringify(comparisons)),
		/** The second order's file handed to three judges, the last one's time over. */
		giveUpSecond: () =>
			meta.set(
				LINE_MARKS.handedOut,
				JSON.stringify([[secondOrder.path, { at: 0, times: 3 }]]),
			),
		drawn,
	};
}

test.each([
	["a tie", () => "tie", { value: 0.5 }],
	["a win", picksV2, { value: 1 }],
] as const)(
	"SH-13: %s in one order counts nothing until the pair's other order is in",
	(_, pick, winRate) => {
		const { drawn, ...pair } = firstOrderIn(pick);
		pair.lineJudges(drawn.n);
		const checked = pair.others();
		pair.firstAnswers();
		expect(pair.tone()).toMatchObject({
			answered: { count: 6, of: 12 },
			n: 0,
			deltas: [],
			standing: "not judged yet",
		});
		expect(pair.tone()?.winRate).toBeUndefined();
		// a check and a yes or no have no second order: as they were
		expect(pair.others()).toEqual(checked);
		pair.allAnswer();
		expect(pair.tone()).toMatchObject({ n: 6, winRate });
	},
);

test("SH-13: a pair whose other order never comes counts on the one it has: its file given up, or its comparison left behind", () => {
	const { drawn, ...pair } = firstOrderIn(() => "tie");
	pair.lineJudges(drawn.n);
	pair.firstAnswers();
	expect(pair.tone()?.n).toBe(0);
	pair.giveUpSecond();
	expect(pair.tone()?.n).toBe(6);

	const { drawn: left, ...behind } = firstOrderIn(() => "tie");
	behind.lineJudges(left.n);
	behind.firstAnswers();
	expect(behind.tone()?.n).toBe(0);
	behind.lineJudges(left.n + 1);
	expect(behind.tone()?.n).toBe(6);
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
	expect(tone?.guardrail).toBe(true);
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
	expect(shown("compare:1")).toContain("tone (judge, draft): v2 better");
	expect(shown("compare:1/p1")).toContain(
		"tone · original shown first: v2 better · reasoning: stub",
	);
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

test("worse on every case is worse; a judge that picks by place contradicts itself on every pair", () => {
	const bench = benchWith([pairwise]);
	withEveryCase(bench);
	const drawn = bench.draw();
	answerEvery(drawn, (first) => (first === "a" ? "A" : "B"));
	const [tone] = bench.verdicts(drawn);
	expect(tone?.standing).toBe("worse");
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
	const drawn = bench.draw("original", "original", {
		askedOn: () => new Map(bench.cases.map((name) => [name, 2])),
	});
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
		agreement: { count: 0, of: 3, opposite: 3 },
		state: "fails",
	});
	expect(facts?.selfCheck).toEqual({
		measure: "test-retest",
		agreement: { count: 6, of: 6, same: 6 },
		state: "holds",
	});
	expect(warm?.selfCheck).toMatchObject({
		agreement: { count: 0, of: 6 },
		state: "fails",
	});
	expect(length?.selfCheck?.state).toBe("unmeasured");
});

test("the original against itself: a tie one way round and a choice the other is no agreement, and no contradiction", () => {
	const names = ["c1", "c2", "c3"];
	const bench = benchWith([pairwise], names);
	for (const name of names)
		for (const k of [1, 2])
			bench.add(
				sampleOf(`exp:1/${name}/original/${k}`, { draft: `text ${name} ${k}` }),
			);
	const drawn = bench.draw("original", "original", {
		askedOn: () => new Map(names.map((name) => [name, 2])),
	});
	answerEvery(drawn, (first) => (first === "a" ? "A" : "tie"));
	const [tone] = bench.verdicts(drawn);
	expect(tone?.selfCheck).toEqual({
		measure: "position consistency",
		agreement: { count: 0, of: 3, opposite: 0 },
		state: "holds",
	});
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

test("what cases can settle: two that agree settle nothing, five wins and six read better, every pair alike is tied", () => {
	const standingOn = (count: number) => {
		const bench = benchWith([pairwise], CASES.slice(0, count));
		withEveryCase(bench);
		const drawn = bench.draw();
		answerEvery(drawn, picksV2);
		return bench.verdicts(drawn)[0];
	};
	const two = standingOn(2);
	expect(two?.standing).toBe("no clear difference");
	expect(two?.winRate).toMatchObject({ value: 1, low: 0 });
	expect(standingOn(5)?.standing).toBe("better");
	expect(standingOn(6)?.standing).toBe("better");
	const alike = benchWith([pairwise]);
	withEveryCase(alike, (name) => `plain ${name}`);
	const drawn = alike.draw();
	expect(drawn.setup.files).toEqual([]);
	const [tied] = alike.verdicts(drawn);
	expect(tied).toMatchObject({ identical: 6, standing: "tied" });
	expect(tied?.winRate).toMatchObject({ value: 0.5 });
});

test("a case a version has no sample of, or fewer than asked, is said with the comparison", () => {
	const bench = benchWith([words]);
	withEveryCase(bench);
	const more = {
		askedOn: () => new Map([...CASES, "c7"].map((name) => [name, 2])),
	};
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
	handed(bench.records, record as ComparisonRecord);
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
		handed(bench.records, record as ComparisonRecord);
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
	// the setup, readable beside the judges' folder; nothing in the folder names a version to a judge
	expect(readdirSync(again.setup.folder)).not.toContain("comparison.md");
	expect(readFileSync(`${again.setup.folder}.md`, "utf8")).toContain(
		`# compare-${again.n}: original against v2, the cases worked on, 6 replays\n\n- tone (judge, draft): read through the reader own`,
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
		for (const name of bench.cases)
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
