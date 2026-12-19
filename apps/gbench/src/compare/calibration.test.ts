// Calibration on node samples (node-replay#D14): the draw blind and shuffled, one criterion per pass on its own nodes,
// labels editable until confirmed, κ with its range, --disagreements, --verify on pairs never labelled; and the export
// joined by sample id across its five kinds, notes grouped with counts. Judges' answers are recorded directly: $0.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
	CalibrationView,
	ComparisonState,
	Rubric,
	RubricCriterion,
	VerbAnswer,
} from "@graph-bench/contracts";
import { exportVerbOf, notesVerb } from "../experiment";
import type { VerbContext } from "../lib/verb-handler";
import {
	type CalibrationSetRecord,
	type ComparisonRecord,
	type ComparisonSetup,
	type JudgeFileRecord,
	type JudgementRecord,
	Records,
	type SampleRecord,
} from "../records";
import { calibrateVerbOf } from "./calibrate-verb";
import {
	type CalibratedExperiment,
	calibrationActed,
	calibrationView,
	draw,
	dueCriteria,
	dueWhy,
	judgesOf,
	verify,
} from "./calibration";
import { compareVerbOf } from "./compare-verb";
import { labelRowsOf, verdictRowsOf } from "./export-rows";

let later = 0;
const clock = () => new Date(Date.parse("2026-12-18T12:00:00Z") + later);
const benches: { home: string; records: Records }[] = [];
afterEach(() => {
	for (const { home, records } of benches.splice(0)) {
		records.close();
		rmSync(home, { recursive: true, force: true });
	}
});

const tone: RubricCriterion = {
	name: "tone",
	asks: "Which reads warmer?",
	grader: "pairwise",
	nodes: ["draft"],
};
const clear: RubricCriterion = {
	name: "clear",
	asks: "How clear is the summary?",
	grader: "single",
	nodes: ["summary"],
	scale: ["1", "2", "3", "4", "5"],
};
const CASES = 40;
const caseName = (at: number) => `c${String(at + 1).padStart(2, "0")}`;
const sampleId = (at: number, version: string) =>
	`exp:1/${caseName(at)}/${version}/1`;

/** `same`: the output is the original's, whichever version wrote it (an identical pair). */
const sampleOf = (at: number, version: string, same = false): SampleRecord => ({
	id: sampleId(at, version),
	caseName: caseName(at),
	version,
	commit: "abc1234",
	nodes: [
		{
			node: "draft",
			output: `draft of ${same ? "original" : version} ${caseName(at)}`,
		},
		{
			node: "summary",
			output: `summary of ${same ? "original" : version} ${caseName(at)}`,
		},
	],
	sources: { question: caseName(at) },
	calls: [
		{
			node: "draft",
			model: "claude-x",
			usage: { input_tokens: 10 },
			cost: 0.01,
			cache: { read: 0, write: 0 },
		},
	],
	cost: 0.01,
	cache: { read: 0, write: 0 },
	ms: 5,
	at: clock().toISOString(),
});

/** One comparison of original and v2 on every case, judged: tone pairwise (odd cases original both ways, even split), clear single (4 against 2). */
function judgedComparison(
	records: Records,
	criteria: RubricCriterion[],
	clearGrades: [number, number] = [4, 2],
) {
	const pairs = Array.from({ length: CASES }, (_, at) => ({
		id: `p${at + 1}`,
		case: caseName(at),
		a: sampleId(at, "original"),
		b: sampleId(at, "v2"),
	}));
	const files: JudgeFileRecord[] = [
		...(["a", "b"] as const).map(
			(first, order): JudgeFileRecord => ({
				grader: "pairwise",
				path: `x/pairwise-tone-1-${order + 1}.txt`,
				answers: `x/pairwise-tone-1-${order + 1}.jsonl`,
				reading: "tone",
				items: pairs.map((pair) => ({
					id: `${pair.id}-${first}`,
					pair: pair.id,
					first,
				})),
			}),
		),
		{
			grader: "single",
			path: "x/single-clear-1.txt",
			answers: "x/single-clear-1.jsonl",
			reading: "clear",
			items: pairs.flatMap((pair) => [
				{ id: `r-${pair.a}`, samples: [pair.a] },
				{ id: `r-${pair.b}`, samples: [pair.b] },
			]),
		},
	];
	const judgements: JudgementRecord[] = pairs.flatMap((pair, at) => [
		{
			from: "pairwise-tone-1-1.jsonl",
			item: `${pair.id}-a`,
			reading: "tone",
			value: 1,
			why: "1 is warmer",
		},
		{
			from: "pairwise-tone-1-2.jsonl",
			item: `${pair.id}-b`,
			reading: "tone",
			value: at % 2 ? 0 : 1,
			why: "the first",
		},
		{
			from: "single-clear-1.jsonl",
			item: `r-${pair.a}`,
			reading: "clear",
			value: clearGrades[0],
		},
		{
			from: "single-clear-1.jsonl",
			item: `r-${pair.b}`,
			reading: "clear",
			value: clearGrades[1],
		},
	]);
	const record = records.comparisons.add(1, () => ({
		experiment: 1,
		a: "original",
		b: "v2",
		selfCheck: false,
		criteria,
		folder: "x",
		pairs,
		files,
		leftOut: [],
		checksFailed: [],
	}));
	records.comparisons.judged(record.n, judgements);
	return record;
}

function bench({
	criteria = [tone, clear],
	clearGrades,
	identical = 0,
}: {
	criteria?: RubricCriterion[];
	clearGrades?: [number, number];
	/** The first cases whose two versions wrote the same outputs: settled ties. */
	identical?: number;
} = {}) {
	const home = mkdtempSync(join(tmpdir(), "gbench-calibration-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	benches.push({ home, records });
	const made = records.experiments.add({
		question: "warmer?",
		setup: { oks: [] },
	});
	for (let at = 0; at < CASES; at++)
		for (const version of ["original", "v2"]) {
			records.samples.add(sampleOf(at, version, at < identical));
			records.experiments.hold(made.n, {
				caseName: caseName(at),
				version,
				k: 1,
				sampleId: sampleId(at, version),
			});
		}
	const rubric: Rubric = { criteria, at: clock().toISOString() };
	const experiment: CalibratedExperiment = { n: made.n, rubric };
	const judged = judgedComparison(records, rubric.criteria, clearGrades);
	if (identical)
		records.comparisons.judged(
			judged.n,
			Array.from({ length: identical }, (_, at) => ({
				from: "settled",
				item: `p${at + 1}`,
				reading: "tone",
				value: 0.5,
				why: "the same output on both sides",
			})),
		);
	const context = {
		folder,
		clock,
		authHeader: undefined,
		records,
	} as VerbContext<Records>;
	const reads = { judged: () => experiment, numbered: () => experiment };
	const calibrate = (
		args: string[] = [],
		flags: Record<string, string | boolean> = {},
	) =>
		calibrateVerbOf(reads)(context, { verb: "calibrate", args, flags, folder });
	return { records, experiment, context, calibrate, folder };
}

const drawnSet = (set: ReturnType<typeof draw>): CalibrationSetRecord => {
	if ("refused" in set) throw new Error(set.refused);
	return set;
};

/** Every pair labelled as `pick` says, criterion by criterion; the grader's own label by default. */
function labelAll(
	records: Records,
	experiment: CalibratedExperiment,
	set: CalibrationSetRecord,
	pick = (pair: CalibrationSetRecord["pairs"][number], criterion: string) =>
		pair.grader[criterion]?.label ?? "tie",
) {
	for (const criterion of set.criteria)
		for (const pair of set.pairs) {
			const told = calibrationActed(records, experiment, {
				act: "label",
				id: pair.id,
				criterion,
				pick: pick(pair, criterion),
			});
			if ("refused" in told) throw new Error(told.refused);
		}
}

test("a draw is blind and shuffled: 30 pairs, half where the judges split, output A by lot, each criterion read on its own nodes", () => {
	const { records, experiment } = bench();
	const set = drawnSet(draw(records, experiment));
	expect(set.pairs.length).toBe(30);
	expect(set.criteria).toEqual(["tone", "clear"]);
	expect(set.pairs.filter(({ half }) => half === "split").length).toBe(15);
	expect(new Set(set.pairs.map(({ first }) => first))).toEqual(
		new Set(["a", "b"]),
	);
	// not in the comparison's order
	expect(set.pairs.map(({ case: of }) => of)).not.toEqual(
		[...set.pairs.map(({ case: of }) => of)].sort(),
	);
	const [pair] = set.pairs;
	if (!pair) throw new Error("no pair");
	const shownA = pair.first === "a" ? "original" : "v2";
	expect(pair.outputs.tone?.[0]).toBe(`draft of ${shownA} ${pair.case}`);
	expect(pair.outputs.clear?.[0]).toBe(`summary of ${shownA} ${pair.case}`);
	// the page sees outputs and labels, nothing of the grader, no agreement while labelling
	const view = calibrationView(records, experiment);
	expect(view.state).toBe("labelling");
	expect(view.agreement).toBeUndefined();
	// GUI-2 (PO): the case's input for the person, behind a fold; never the grader's
	expect(Object.keys(view.set?.pairs[0] ?? {}).sort()).toEqual([
		"case",
		"id",
		"input",
		"labels",
		"outputs",
	]);
	expect(JSON.stringify(view)).not.toContain("is warmer");
});

test("a pair with the same output on both sides (a settled tie) is never drawn (GP1 GUI-16)", () => {
	const { records, experiment } = bench({ identical: 12 });
	const set = drawnSet(draw(records, experiment));
	const identicalCases = new Set(
		Array.from({ length: 12 }, (_, at) => caseName(at)),
	);
	expect(set.pairs.length).toBe(CASES - 12);
	expect(set.pairs.filter((pair) => identicalCases.has(pair.case))).toEqual([]);
});

/**
 * Versions that repeat themselves, graded alone: `cases` cases, per case 4 pairs of the two, of which one has the same text
 * on both sides and one is another's turned round, and 2 pairs of the original against itself.
 */
function repeating(cases: number, isOriginalAlone = false) {
	const made = bench({ criteria: [clear] });
	const { records } = made;
	const texts: Record<string, string> = {
		"original/1": "plain",
		"original/2": "plain",
		"original/3": "curt",
		"original/4": "warm",
		"v2/1": "plain",
		"v2/2": "warm",
		"v2/3": "warm",
		"v2/4": "plain",
	};
	const id = (of: string, sample: string) =>
		`exp:1/${of}/${sample.replace("/", "/k")}`;
	const named = Array.from({ length: cases }, (_, at) => `r${at}`);
	for (const of of named)
		for (const [sample, text] of Object.entries(texts))
			records.samples.add({
				...sampleOf(0, "original"),
				id: id(of, sample),
				caseName: of,
				nodes: [{ node: "summary", output: `${text} ${of}` }],
			});
	records.comparisons.redraw(1, {
		...(records.comparisons.get(1)?.setup as ComparisonSetup),
		pairs: [],
		selfCheck: isOriginalAlone,
	});
	const compared = (a: string, b: string, pairsOf: [string, string][]) => {
		const pairs = named.flatMap((of) =>
			pairsOf.map(([one, other], at) => ({
				id: `${of}-${at}`,
				case: of,
				a: id(of, `${a}/${one}`),
				b: id(of, `${b}/${other}`),
			})),
		);
		const items = [...new Set(pairs.flatMap((pair) => [pair.a, pair.b]))].map(
			(sample) => ({ id: `g-${sample}`, samples: [sample] }),
		);
		const { n } = records.comparisons.add(1, () => ({
			experiment: 1,
			a,
			b,
			selfCheck: a === b,
			criteria: [clear],
			folder: "x",
			pairs,
			files: [
				{
					grader: "single",
					path: "x/one.txt",
					answers: "x/one.jsonl",
					reading: "clear",
					items,
				},
			],
			leftOut: [],
			checksFailed: [],
		}));
		records.comparisons.judged(
			n,
			items.map((item) => ({
				from: "one.jsonl",
				item: item.id,
				reading: "clear",
				value: item.id.includes("v2") ? 4 : 3,
			})),
		);
	};
	compared("original", "original", [
		["1", "3"],
		["2", "3"],
	]);
	if (!isOriginalAlone)
		compared("original", "v2", [
			["1", "1"],
			["2", "2"],
			["3", "3"],
			["4", "4"],
		]);
	return made;
}

/** A pair's two texts, whichever came first. */
const bothTexts = (pair: CalibrationSetRecord["pairs"][number]) =>
	[...(pair.outputs.clear ?? [])].sort().join(" | ");

test("a draw asks each question once: no pair of the self-check, none of one text, none repeated or turned round, the cases even", () => {
	const { records, experiment } = repeating(20);
	const { pairs } = drawnSet(draw(records, experiment));
	const versus = records.comparisons
		.of(1)
		.filter(({ setup }) => !setup.selfCheck);
	expect(
		pairs.filter((pair) => !versus.some(({ n }) => n === pair.comparison)),
	).toEqual([]);
	expect(
		pairs.filter(({ outputs }) => outputs.clear?.[0] === outputs.clear?.[1]),
	).toEqual([]);
	expect(new Set(pairs.map(bothTexts)).size).toBe(pairs.length);
	// 2 distinct pairs a case: 30 of the 40 there are, no case twice before each is asked once
	expect(pairs.length).toBe(30);
	const perCase = [...Map.groupBy(pairs, (pair) => pair.case).values()].map(
		(held) => held.length,
	);
	expect([perCase.length, Math.min(...perCase), Math.max(...perCase)]).toEqual([
		20, 1, 2,
	]);
});

test("fewer distinct pairs than wanted: as many as there are, said with the number, and no grader trusted on under 20", async () => {
	const { records, experiment, calibrate } = repeating(6);
	const drawn = await calibrate();
	expect(drawn.text).toContain("12 pairs drawn");
	expect(drawn.text).toContain(
		"30 wanted, these are all the distinct ones: under 20 no grader reads trusted",
	);
	const [set] = records.calibrations.of(1) as CalibrationSetRecord[];
	labelAll(records, experiment, set as CalibrationSetRecord);
	const { agreement } = calibrationView(records, experiment);
	expect(agreement?.[0]).toMatchObject({
		n: 12,
		agreement: 1,
		trust: "too few pairs",
	});
	// labels that all agree leave room still: never a range of no width
	expect(agreement?.[0]?.kappaNa ?? agreement?.[0]?.kappaCi[0]).not.toBe(1);
	// the same comparison asks nothing again; nothing is drawn twice
	expect(dueCriteria(records, experiment)).toEqual([]);
	expect((await calibrate()).text).toContain(
		"too few pairs to trust a grader on",
	);
	expect(verify(records, experiment, "clear")).toHaveProperty("refused");
});

test("with the original alone its self-check's pairs are asked, each once; compared with a version since, it is due again", () => {
	const alone = repeating(20, true);
	const set = drawnSet(draw(alone.records, alone.experiment));
	expect(set.pairs.length).toBe(20);
	expect(new Set(set.pairs.map(bothTexts)).size).toBe(20);
	const short = repeating(6, true);
	labelAll(
		short.records,
		short.experiment,
		drawnSet(draw(short.records, short.experiment)),
	);
	expect(dueCriteria(short.records, short.experiment)).toEqual([]);
	const { setup } = short.records.comparisons.get(2) ?? {};
	later = 60_000;
	short.records.comparisons.add(1, () => ({
		...(setup as ComparisonSetup),
		b: "v2",
		selfCheck: false,
	}));
	later = 0;
	expect(dueWhy(short.records, short.experiment)).toContain(
		"under 20 pairs labelled",
	);
});

test("a split is the judges' answers differing (NEW-5): single grades equal on every pair draw by lot, said as no split", async () => {
	const { calibrate } = bench({ criteria: [clear], clearGrades: [5, 5] });
	const answer = await calibrate();
	expect(answer.text).toContain("pairs drawn (by lot, no split)");
	// one grade apart is the judges' answers differing: drawn as split
	const near = bench({ criteria: [clear], clearGrades: [5, 4] });
	const set = drawnSet(draw(near.records, near.experiment));
	expect(set.pairs.some(({ half }) => half === "split")).toBe(true);
});

/** A draw as older rules made it: its first `count` pairs with one text on both sides. */
function asOlderRulesDrew(
	records: Records,
	set: CalibrationSetRecord,
	count: number,
	labelled = 0,
): void {
	const pairs = set.pairs.map((pair, at) => ({
		...pair,
		outputs:
			at < count
				? Object.fromEntries(
						set.criteria.map((name) => [name, ["same", "same"]]),
					)
				: pair.outputs,
		labels:
			at >= count && at < count + labelled
				? Object.fromEntries(set.criteria.map((name) => [name, "A"]))
				: {},
	}));
	records.calibrations.remove(set.n);
	records.calibrations.add(1, "calibrate", {
		criteria: set.criteria,
		basis: set.basis,
		pairs,
	} as Parameters<typeof records.calibrations.add>[2]);
}

test("a draw of older rules: with no label drawn again by itself, saying why; with labels only its empty pairs leave, --again filling it up, the labels kept", async () => {
	const { records, experiment, calibrate } = bench();
	await calibrate();
	const newest = () =>
		records.calibrations.of(1).at(-1) as CalibrationSetRecord;
	asOlderRulesDrew(records, newest(), 10);
	const drawn = await calibrate();
	expect(drawn.text).toStartWith(
		"the 30 pairs waiting are drawn again: 10 have the same text on both sides, or repeat another. 30 pairs drawn",
	);
	expect(records.calibrations.of(1)).toHaveLength(1);
	const isOneText = ({ outputs }: CalibrationSetRecord["pairs"][number]) =>
		Object.values(outputs).some(([one, other]) => one === other);
	expect(newest().pairs.some(isOneText)).toBe(false);
	// four labelled: only the empty ones nobody labelled leave
	asOlderRulesDrew(records, newest(), 10, 4);
	const righted = await calibrate();
	expect(righted.text).toBe(
		"pairs no one labelled left the draw: 10 have the same text on both sides, or repeat another; --again draws others for them, the labels kept\n4 of 20 pairs labelled on the Calibration screen: tell them nothing of the judges meanwhile",
	);
	expect(righted.next.at(-1)).toBe("gbench calibrate --again");
	expect((await calibrate()).next).toHaveLength(1);
	const again = await calibrate([], { again: true });
	expect(again.text).toStartWith("4 kept with their labels. 30 pairs drawn");
	const { pairs } = newest();
	expect(pairs).toHaveLength(30);
	expect(pairs.filter(({ labels }) => labels.tone === "A")).toHaveLength(4);
	// a row a sample on two criteria: the four labels once, not in both draws
	expect(labelRowsOf(records, 1)).toHaveLength(16);
	// its words changed meanwhile: no one can label it, so it is drawn again
	if (experiment.rubric)
		experiment.rubric.criteria = [{ ...tone, asks: "Kinder?" }, clear];
	const reworded = await calibrate();
	expect(reworded.text).toContain("under the rubric in force");
	expect(reworded.exit).toBe(2);
});

test("labels stay editable until confirmed, each change kept; a draw not wholly labelled cannot be confirmed", () => {
	const { records, experiment } = bench();
	const set = drawnSet(draw(records, experiment));
	const [pair] = set.pairs;
	if (!pair) throw new Error("no pair");
	expect(
		calibrationActed(records, experiment, { act: "confirm", n: set.n }),
	).toEqual({ refused: "30 pairs still to label" });
	labelAll(records, experiment, set);
	const was = calibrationView(records, experiment).set?.pairs[0]?.labels.tone;
	const changed = calibrationActed(records, experiment, {
		act: "label",
		id: set.pairs[0]?.id ?? "",
		criterion: "tone",
		pick: was === "A" ? "B" : "A",
		...(was ? { was } : {}),
	}) as CalibrationView;
	expect(changed.set?.changes).toBe(1);
	expect(changed.state).toBe("done");
	// a stale tab's label is refused
	expect(
		calibrationActed(records, experiment, {
			act: "label",
			id: pair.id,
			criterion: "tone",
			pick: "tie",
			...(was ? { was } : {}),
		}),
	).toEqual({ refused: "this label changed meanwhile, in another tab" });
	expect(
		"refused" in
			calibrationActed(records, experiment, { act: "confirm", n: set.n + 1 }),
	).toBe(true);
	const confirmed = calibrationActed(records, experiment, {
		act: "confirm",
		n: set.n,
	}) as CalibrationView;
	expect(confirmed.set?.confirmed).toBeDefined();
	expect(confirmed.set?.pairs).toEqual([]);
	expect(
		calibrationActed(records, experiment, {
			act: "label",
			id: pair.id,
			criterion: "tone",
			pick: "tie",
		}),
	).toEqual({
		refused:
			"no draw is open to labels: the newest is confirmed or its words changed",
	});
});

test("calibrate draws, says how far the person is, then κ with its range per criterion; --disagreements lists the pairs labelled otherwise", async () => {
	const { records, experiment, calibrate } = bench();
	const drawn = await calibrate();
	expect(drawn.exit).toBe(7);
	expect(drawn.text).toContain(
		"30 pairs drawn (15 by lot, 15 where the judges split)",
	);
	const set = records.calibrations.of(experiment.n)[0] as CalibrationSetRecord;
	expect((await calibrate()).text).toContain("0 of 30 pairs labelled");
	// the person agrees with the clarity grader everywhere, and on tone says the opposite of every non-tie
	labelAll(records, experiment, set, (pair, criterion) => {
		const grader = pair.grader[criterion]?.label ?? "tie";
		return criterion === "clear"
			? grader
			: grader === "A"
				? "B"
				: grader === "B"
					? "A"
					: "tie";
	});
	const standing = await calibrate();
	expect(standing.exit).toBe(0);
	expect(standing.text).toMatch(
		/^clear {2}κ 1\.00 \(0\.9\d–1\.00\) · 100 % · 100 % without ties · 30 pairs · trusted$/m,
	);
	expect(standing.text).toMatch(
		/^tone {2}κ -?\d\.\d\d \(-?\d\.\d\d–-?\d\.\d\d\) · .* · not trusted$/m,
	);
	// beside every verdict those judges gave
	const [compared] = records.comparisons
		.of(1)
		.filter(({ setup }) => !setup.selfCheck);
	const judges = judgesOf(records, compared as ComparisonRecord);
	expect(judges.clear).toEqual({ standing: "agrees", same: 30, of: 30 });
	expect(judges.tone).toMatchObject({ standing: "disagrees", of: 30 });
	expect(standing.next).toEqual(["gbench calibrate --disagreements tone"]);
	const disagreeing = await calibrate([], { disagreements: "tone" });
	const odd = set.pairs.filter(
		({ grader }) => grader.tone?.label !== "tie",
	).length;
	expect(disagreeing.text).toContain(`${odd} pairs labelled otherwise on tone`);
	expect(disagreeing.text).toMatch(
		/person [AB] · grader [AB]\n {2}A: draft of/,
	);
});

test("--verify draws on a changed criterion only pairs never labelled before; an unchanged one carries and is not due", async () => {
	const { records, experiment, calibrate } = bench();
	const first = drawnSet(draw(records, experiment));
	labelAll(records, experiment, first);
	expect((await calibrate([], { verify: "tone" })).text).toContain(
		"tone is calibrated under its words now",
	);
	// the person and agent fix tone's words; the judges read the same samples again under them
	const fixed: RubricCriterion = {
		...tone,
		asks: "Which reads warmer to a customer?",
	};
	if (experiment.rubric) experiment.rubric.criteria = [fixed, clear];
	judgedComparison(records, [fixed, clear]);
	expect(calibrationView(records, experiment).due).toBe(
		"tone: the words changed since the labels",
	);
	const verified = await calibrate([], { verify: "tone" });
	expect(verified.exit).toBe(7);
	const again = records.calibrations
		.of(experiment.n)
		.at(-1) as CalibrationSetRecord;
	expect(again.kind).toBe("verify");
	expect(again.criteria).toEqual(["tone"]);
	const labelledBefore = new Set(first.pairs.map(({ samples }) => samples.a));
	expect(again.pairs.length).toBe(CASES - 30);
	expect(again.pairs.some(({ samples }) => labelledBefore.has(samples.a))).toBe(
		false,
	);
	// clear's labels carry to the rubric that left its words alone
	expect(
		calibrationView(records, experiment).set?.criteria.map(({ name }) => name),
	).toEqual(["tone"]);
	expect(verify(records, experiment, "clear")).toMatchObject({
		refused: expect.stringContaining("clear is calibrated"),
	});
});

test("export writes five kinds of JSONL joined by sample_id; notes are grouped into failure types with counts", async () => {
	const { records, experiment, context, folder } = bench();
	const set = drawnSet(draw(records, experiment));
	labelAll(records, experiment, set);
	const [noted] = set.pairs;
	const sample = noted?.samples.a ?? "";
	records.notes.add(sample, "too formal");
	records.notes.add(sample, "repeats the question");
	records.notes.add(sampleId(1, "v2"), "too formal again");
	const request = (
		verb: "export" | "notes",
		args: string[],
		flags: Record<string, string | boolean> = {},
	) => ({ verb, args, flags, folder });
	const exported = exportVerbOf({ verdictRowsOf, labelRowsOf });
	const rowsOf = async (kind: string) => {
		const answer: VerbAnswer = await exported(
			context,
			request("export", ["exp:1", kind]),
		);
		const { file } = answer.data as { file: string };
		return readFileSync(file, "utf8")
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line) as Record<string, unknown>);
	};
	const kinds = ["samples", "calls", "verdicts", "labels", "notes"];
	const all = Object.fromEntries(
		await Promise.all(
			kinds.map(async (kind) => [kind, await rowsOf(kind)] as const),
		),
	);
	expect(all.samples).toHaveLength(CASES * 2);
	expect(all.calls).toHaveLength(CASES * 2);
	expect(all.labels).toHaveLength(30 * 2 * 2);
	expect(all.notes).toHaveLength(3);
	for (const kind of kinds)
		expect(
			all[kind]?.filter((row) => row.sample_id === sample).length,
		).toBeGreaterThan(0);
	const toneOfSample = all.verdicts?.filter(
		(row) => row.sample_id === sample && row.criterion === "tone",
	);
	expect(toneOfSample?.map(({ value }) => value)).toEqual([
		1,
		expect.any(Number),
	]);
	expect(
		(await exported(context, request("export", ["exp:1", "nonsense"]))).exit,
	).toBe(2);

	const ids = [`${sample}#1`, `${sampleId(1, "v2")}#1`];
	const typed = await notesVerb(
		context,
		request("notes", ["exp:1", ...ids], { type: "too formal" }),
	);
	expect(typed.text).toContain("too formal: 2 notes of exp:1");
	const grouped = await notesVerb(
		context,
		request("notes", ["exp:1"], { group: true }),
	);
	expect(grouped.text).toContain("3 notes on exp:1's samples");
	expect(grouped.text).toContain("  too formal: 2\n  no type: 1");
	expect(
		(await rowsOf("notes")).find((row) => row.note_id === ids[0])?.types,
	).toEqual(["too formal"]);
	expect(
		(
			await notesVerb(
				context,
				request("notes", ["exp:1", "exp:1/zz/v2/1#1"], { type: "x" }),
			)
		).exit,
	).toBe(2);
});

test("calibrate --skip keeps the person's words, closes the draw being labelled and is never a label; a change asks again", async () => {
	const { records, experiment, calibrate } = bench();
	await calibrate();
	expect((await calibrate([], { skip: true })).exit).toBe(2);
	const skipped = await calibrate([], {
		skip: "not today, the outputs are fine",
	});
	expect(skipped.text).toBe(
		"exp:1: not calibrated, skipped in their words: “not today, the outputs are fine”; the draw being labelled (0 of 30) is closed",
	);
	const view = calibrationView(records, experiment);
	expect(view.state).toBe("skipped");
	expect(view.skipped?.words).toBe("not today, the outputs are fine");
	expect(view.set).toBeUndefined();
	expect(view.agreement).toBeUndefined();
	expect(labelRowsOf(records, experiment.n)).toEqual([]);
	expect(
		"refused" in
			calibrationActed(records, experiment, {
				act: "label",
				id: "x",
				criterion: "tone",
				pick: "A",
			}),
	).toBe(true);
	// the rubric's words change: calibration is asked for again
	if (experiment.rubric)
		experiment.rubric.criteria = [
			{ ...tone, asks: "Which reads kinder?" },
			clear,
		];
	expect(calibrationView(records, experiment).due).toBe(
		"tone: the words changed since the skip",
	);
});

test("a new judge model or judge brief makes every criterion due again; unchanged, the labels carry", async () => {
	const { records, experiment, calibrate } = bench();
	expect((await calibrate([], { "judge-model": "claude-a" })).exit).toBe(7);
	const first = records.calibrations.of(
		experiment.n,
	)[0] as CalibrationSetRecord;
	expect(first.basis.judgeModel).toBe("claude-a");
	expect((await calibrate([], { "judge-model": "claude-b" })).text).toContain(
		"the judge model claude-b is taken at the next draw",
	);
	labelAll(records, experiment, first);
	expect((await calibrate()).text).toContain("calibrated by the person");
	expect((await calibrate([], { "judge-model": "claude-a" })).exit).toBe(0);
	const due = await calibrate([], { "judge-model": "claude-b" });
	expect(due.text).toContain(
		"calibration due again: the judge model changed (claude-a → claude-b). 10 pairs drawn",
	);
	const again = records.calibrations
		.of(experiment.n)
		.at(-1) as CalibrationSetRecord;
	expect(again.criteria).toEqual(["tone", "clear"]);
	expect(again.basis.judgeModel).toBe("claude-b");
	// a judge brief now where there was none: every criterion due, none carries
	const briefed: CalibratedExperiment = {
		...experiment,
		rubric: {
			...(experiment.rubric as Rubric),
			judge: { name: "coach@1", text: "Read as a hiring coach." },
		},
	};
	expect(dueWhy(records, briefed)).toBe("the judge brief changed");
	expect(dueCriteria(records, briefed)).toEqual(["tone", "clear"]);
});

test("translations are kept for the person alone: beside both outputs on the labelling screen, never in a judge's file", async () => {
	const { records, experiment, context, folder } = bench();
	const sent = (text: string) =>
		compareVerbOf({
			judged: () => ({
				n: experiment.n,
				rubric: experiment.rubric,
				versions: [{ name: "original" }, { name: "v2" }],
			}),
			samplesOf: (held, n, version) =>
				held.experiments
					.held(n)
					.filter((each) => each.version === version)
					.flatMap((each) => held.samples.get(each.sampleId) ?? []),
		})(context, {
			verb: "compare",
			args: [],
			flags: { translations: "-" },
			folder,
			inputText: text,
		});
	expect((await sent("not json")).exit).toBe(2);
	expect(
		(await sent(JSON.stringify({ sample: "exp:1/zz/v2/1", text: "x" }))).exit,
	).toBe(2);
	const lines = Array.from({ length: CASES }, (_, at) =>
		["original", "v2"].map((version) =>
			JSON.stringify({
				sample: sampleId(at, version),
				text: `TRANSLATED ${version} ${caseName(at)}`,
			}),
		),
	).flat();
	expect((await sent(lines.join("\n"))).text).toContain(
		`${CASES * 2} translations kept, for the person alone`,
	);
	drawnSet(draw(records, experiment));
	const [pair] = calibrationView(records, experiment).set?.pairs ?? [];
	const shownA = pair?.outputs.tone?.[0].includes("original")
		? "original"
		: "v2";
	expect(pair?.translations?.[0]).toBe(`TRANSLATED ${shownA} ${pair?.case}`);
	// the judges read the samples as the reader reads them, never a translation
	const compared = await compareVerbOf({
		judged: () => ({
			n: experiment.n,
			rubric: experiment.rubric,
			versions: [{ name: "original" }, { name: "v2" }],
		}),
		samplesOf: (held, n, version) =>
			held.experiments
				.held(n)
				.filter((each) => each.version === version)
				.flatMap((each) => held.samples.get(each.sampleId) ?? []),
	})(context, {
		verb: "compare",
		args: ["original", "v2"],
		flags: { again: true },
		folder,
	});
	const files = (compared.data as { comparison: ComparisonState }).comparison
		.files;
	expect(files.length).toBeGreaterThan(0);
	for (const file of files)
		expect(readFileSync(file.path, "utf8")).not.toContain("TRANSLATED");
});
