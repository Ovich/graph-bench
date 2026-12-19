// The pairs the person may label: offered by themselves once there are enough, blind and shuffled, one question per pass on
// its own steps, labels editable until confirmed; how far each judge agrees, with its range. Judges' answers are recorded
// directly: $0.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
	CalibrationView,
	Rubric,
	RubricCriterion,
} from "@graph-bench/contracts";
import {
	type CalibrationSetRecord,
	type ComparisonRecord,
	type ComparisonSetup,
	type JudgeFileRecord,
	type JudgementRecord,
	Records,
	type SampleRecord,
} from "../records";
import {
	type CalibratedExperiment,
	calibrationActed,
	calibrationView,
	dueCriteria,
	judgesOf,
	labelledOtherwise,
	offerPairs,
} from "./calibration";

const later = 0;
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
	const made = records.experiments.add("warmer?", {});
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
	return { records, experiment };
}

/** The pairs on the labelling screen once the bench offered them. */
function offered(
	records: Records,
	experiment: CalibratedExperiment,
): CalibrationSetRecord {
	offerPairs(records, experiment);
	const set = records.calibrations.of(experiment.n).at(-1);
	if (!set) throw new Error("no pair offered");
	return set;
}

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
	const set = offered(records, experiment);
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
	const set = offered(records, experiment);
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
	const { pairs } = offered(records, experiment);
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

test("fewer distinct pairs than can tell are not offered: the judge stays unchecked, and nothing waits", () => {
	const { records, experiment } = repeating(6);
	offerPairs(records, experiment);
	expect(records.calibrations.of(experiment.n)).toEqual([]);
	expect(calibrationView(records, experiment)).toMatchObject({
		state: "not calibrated",
	});
	const compared = records.comparisons.of(1).at(-1) as ComparisonRecord;
	expect(judgesOf(records, compared).clear).toEqual({ standing: "unchecked" });
});

test("with the original alone its self-check's pairs are offered, each once", () => {
	const alone = repeating(20, true);
	const set = offered(alone.records, alone.experiment);
	expect(set.pairs.length).toBe(20);
	expect(new Set(set.pairs.map(bothTexts)).size).toBe(20);
});

test("a split is the judges' answers differing (NEW-5): single grades equal on every pair are drawn by lot, one apart as split", () => {
	const halvesOf = (clearGrades: [number, number]) => {
		const { records, experiment } = bench({ criteria: [clear], clearGrades });
		return new Set(offered(records, experiment).pairs.map(({ half }) => half));
	};
	expect(halvesOf([5, 5])).toEqual(new Set(["random"]));
	expect(halvesOf([5, 4]).has("split")).toBe(true);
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

test("pairs of older rules: with no label drawn anew; with labels only the empty ones leave, the labels kept; a question reworded, drawn anew", () => {
	const { records, experiment } = bench();
	const isOneText = ({ outputs }: CalibrationSetRecord["pairs"][number]) =>
		Object.values(outputs).some(([one, other]) => one === other);
	asOlderRulesDrew(records, offered(records, experiment), 10);
	const anew = offered(records, experiment);
	expect(records.calibrations.of(1)).toHaveLength(1);
	expect(anew.pairs).toHaveLength(30);
	expect(anew.pairs.some(isOneText)).toBe(false);
	// four labelled: only the empty ones nobody labelled leave
	asOlderRulesDrew(records, anew, 10, 4);
	const righted = offered(records, experiment);
	expect(righted.pairs).toHaveLength(20);
	expect(righted.pairs.some(isOneText)).toBe(false);
	expect(
		righted.pairs.filter(({ labels }) => labels.tone === "A"),
	).toHaveLength(4);
	// nothing changed: the same pairs wait
	expect(offered(records, experiment)).toEqual(righted);
	const reworded = { ...tone, asks: "Kinder?" };
	if (experiment.rubric) experiment.rubric.criteria = [reworded, clear];
	judgedComparison(records, [reworded, clear]);
	const again = offered(records, experiment);
	expect(again.n).not.toBe(righted.n);
	expect(calibrationView(records, experiment).set?.criteria[0]?.asks).toBe(
		"Kinder?",
	);
});

test("labels stay editable until confirmed, each change kept; a draw not wholly labelled cannot be confirmed", () => {
	const { records, experiment } = bench();
	const set = offered(records, experiment);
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

test("how far each judge agrees: κ with its range, beside every verdict it gave; the pairs labelled otherwise with both outputs", () => {
	const { records, experiment } = bench();
	const set = offered(records, experiment);
	// the person agrees with the clarity judge everywhere, and on tone says the opposite of every non-tie
	const opposite = { A: "B", B: "A", tie: "tie" } as const;
	labelAll(records, experiment, set, (pair, criterion) => {
		const said = pair.grader[criterion]?.label ?? "tie";
		return criterion === "clear" ? said : opposite[said];
	});
	const view = calibrationView(records, experiment);
	expect(view.state).toBe("done");
	const on = (name: string) =>
		view.agreement?.find(({ criterion }) => criterion === name);
	expect(on("clear")).toMatchObject({
		kappa: 1,
		agreement: 1,
		agreementNoTies: 1,
		n: 30,
		trust: "trusted",
	});
	// labels that all agree leave room still: never a range of no width
	expect(on("clear")?.kappaCi[0]).toBeLessThan(1);
	expect(on("tone")?.trust).toBe("not trusted");
	const [compared] = records.comparisons.of(1);
	const judges = judgesOf(records, compared as ComparisonRecord);
	expect(judges.clear).toEqual({ standing: "agrees", same: 30, of: 30 });
	expect(judges.tone).toMatchObject({ standing: "disagrees", of: 30 });
	const odd = set.pairs.filter(
		({ grader }) => grader.tone?.label !== "tie",
	).length;
	const [otherwise] = view.disagreements ?? [];
	expect(otherwise?.criterion).toBe("tone");
	expect(otherwise?.pairs).toHaveLength(odd);
	expect(otherwise?.pairs[0]?.outputs[0]).toContain("draft of");
	// told to the agent in the versions' names, with the judge's own reason
	const told = labelledOtherwise(records, compared as ComparisonRecord);
	expect(Object.keys(told)).toEqual(["tone"]);
	expect(told.tone).toHaveLength(odd);
	expect(told.tone?.every(({ person, judge }) => person !== judge)).toBe(true);
	expect(new Set(told.tone?.map(({ judge }) => judge))).toEqual(
		new Set(["original"]),
	);
});

test("a question reworded is offered again on pairs never labelled; one left alone keeps its labels", () => {
	const { records, experiment } = bench();
	// five fewer cases labelled than there are twenty left
	const first = offered(records, experiment);
	labelAll(records, experiment, first);
	expect(dueCriteria(records, experiment)).toEqual([]);
	expect(offered(records, experiment).n).toBe(first.n);
	const fixed = { ...tone, asks: "Which reads warmer to a customer?" };
	if (experiment.rubric) experiment.rubric.criteria = [fixed, clear];
	judgedComparison(records, [fixed, clear]);
	expect(dueCriteria(records, experiment)).toEqual(["tone"]);
	// ten pairs no one labelled: too few to tell, so nothing new is offered, and clear's labels stand
	expect(offered(records, experiment).n).toBe(first.n);
	const view = calibrationView(records, experiment);
	expect(view.agreement?.map(({ criterion }) => criterion)).toEqual(["clear"]);
});

test("a brief to the judges changes what they are told: every question is due again", () => {
	const { records, experiment } = bench();
	labelAll(records, experiment, offered(records, experiment));
	const briefed: CalibratedExperiment = {
		...experiment,
		rubric: {
			...(experiment.rubric as Rubric),
			judge: { name: "coach@1", text: "Read as a hiring coach." },
		},
	};
	expect(dueCriteria(records, briefed)).toEqual(["tone", "clear"]);
});

test("nobody is asked about a conversation held back", () => {
	const { records, experiment } = bench();
	const heldBack = Array.from({ length: 10 }, (_, at) => caseName(at));
	const set = offered(records, { ...experiment, heldBack });
	expect(set.pairs.some((pair) => heldBack.includes(pair.case))).toBe(false);
	expect(set.pairs).toHaveLength(30);
});
