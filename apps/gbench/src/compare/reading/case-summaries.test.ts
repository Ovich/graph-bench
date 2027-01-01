// A case over its pairs (node-replay T13): the paired differences from the verdicts, the spread of its own samples and the unstable flag.
import { expect, test } from "bun:test";
import {
	type CriterionVerdict,
	casesByWay,
	type PairRow,
} from "@graph-bench/contracts";
import type { ComparisonSetup, JudgementRecord } from "../../records";
import { caseSummariesOf } from "./case-summaries";
import { verdictsOf } from "./verdicts";

const row = (
	id: string,
	name: string,
	tone: { a: number; b: number },
	pick: number,
): PairRow => ({
	id,
	case: name,
	readings: [
		{ reading: "tone", grader: "single", ...tone },
		{ reading: "pick", grader: "pairwise", bShare: pick },
	],
});

const verdict = {
	reading: "tone",
	deltas: [
		{ case: "c1", delta: -1.5 },
		{ case: "c2", delta: 0 },
	],
} as CriterionVerdict;

test("a case counts its pairs and takes its delta from the verdict, on the answers in", () => {
	const [one, two] = caseSummariesOf(
		[
			row("p1", "c1", { a: 4, b: 2 }, 0.5),
			row("p2", "c1", { a: 3, b: 4 }, 1),
			row("p3", "c2", { a: 3, b: 3 }, 0.5),
		],
		[verdict],
	);
	expect(one).toMatchObject({
		case: "c1",
		pairs: 2,
		deltas: [{ reading: "tone", delta: -1.5 }],
	});
	expect(two).toMatchObject({
		case: "c2",
		pairs: 1,
		unstable: false,
	});
	// one of its pairs still with the judges: its difference is of the others, as the verdict counts it
	const half = row("p2", "c1", { a: 3, b: 4 }, 1);
	const [waiting] = caseSummariesOf(
		[
			row("p1", "c1", { a: 4, b: 2 }, 0.5),
			{
				...half,
				readings: half.readings.map(({ reading, grader }) => ({
					reading,
					grader,
					pending: true as const,
				})),
			},
		],
		[verdict],
	);
	expect(waiting?.deltas).toEqual([{ reading: "tone", delta: -1.5 }]);
});

test("a case whose own samples spread two grade points or more, or whose picks go both ways, is unstable", () => {
	const [steady] = caseSummariesOf(
		[
			row("p1", "c1", { a: 3, b: 3 }, 0.5),
			row("p2", "c1", { a: 4, b: 3 }, 0.5),
		],
		[],
	);
	expect(steady?.spread.value).toBe(0.25);
	expect(steady?.unstable).toBe(false);
	const [graded] = caseSummariesOf(
		[
			row("p1", "c1", { a: 2, b: 3 }, 0.5),
			row("p2", "c1", { a: 4, b: 3 }, 0.5),
		],
		[],
	);
	expect(graded).toMatchObject({
		spread: { value: 0.5, reading: "tone" },
		unstable: true,
	});
	const [picked] = caseSummariesOf(
		[row("p1", "c1", { a: 3, b: 3 }, 0), row("p2", "c1", { a: 3, b: 3 }, 1)],
		[],
	);
	expect(picked).toMatchObject({
		spread: { value: 1, reading: "pick" },
		unstable: true,
	});
});

test("each case says how it went on the first question to improve, by its mean, never by the most of its replays", () => {
	const verdictOf = (reading: string, deltas: number[], guardrail?: object) =>
		({
			reading,
			guardrail,
			deltas: deltas.map((delta, at) => ({ case: `c${at + 1}`, delta })),
		}) as unknown as CriterionVerdict;
	const pairs = ["c1", "c2", "c3", "c4"].map((of, at) =>
		row(`p${at}`, of, { a: 3, b: 3 }, 0.5),
	);
	const cases = caseSummariesOf(pairs, [
		verdictOf("polite", [-1, -1, -1, -1], {}),
		// two replays a little better, one much worse: worse
		verdictOf("tone", [0.4, 0, -0.2]),
		verdictOf("short", [-1, -1, -1, -1]),
	]);
	expect(cases.map(({ goal }) => goal)).toEqual([
		"better",
		"same",
		"worse",
		undefined,
	]);
});

/** Shares that cancel out only when they are added in one order, so a list worked out otherwise would show. */
const SHARES = [0, 1 / 3, 0.1, 0.5, 0.7, 2 / 3, 1];

test("the cases behind each number are as many as it says, whatever the conversations they come from", () => {
	let seed = 7;
	const next = (most: number) => {
		seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
		return seed % most;
	};
	for (let round = 0; round < 300; round++) {
		const names = Array.from({ length: 1 + next(14) }, (_, at) => `c${at}`);
		const threads = Object.fromEntries(
			names.map((name) => [name, `t${next(6)}`]),
		);
		const setup = {
			a: "original",
			b: "v2",
			criteria: [
				{
					name: "right",
					grader: "programmatic",
					check: "right",
					nodes: ["reply"],
				},
			],
			pairs: names.flatMap((name) =>
				[1, 2, 3].map((k) => ({
					id: `${name}/${k}`,
					case: name,
					a: `${name}/a/${k}`,
					b: `${name}/b/${k}`,
				})),
			),
			files: [],
			threads,
			confidence: 0.95,
		} as unknown as ComparisonSetup;
		// some replays have no answer: their case may be counted in nothing
		const answered = setup.pairs
			.flatMap((pair) => [pair.a, pair.b])
			.filter(() => next(5) > 0);
		const verdicts = verdictsOf(
			setup,
			answered.map(
				(item): JudgementRecord => ({
					from: "checks",
					item,
					reading: "right",
					value: SHARES[next(SHARES.length)] ?? 0,
				}),
			),
		);
		const rows = setup.pairs.map((pair) => ({
			id: pair.id,
			case: pair.case,
			readings: [],
		}));
		const { better, same, worse } = casesByWay(
			caseSummariesOf(rows, verdicts, threads),
			"right",
		);
		const [verdict] = verdicts as [CriterionVerdict];
		expect([better.length, worse.length]).toEqual([
			verdict.moved.up,
			verdict.moved.down,
		]);
		expect([...better, ...same, ...worse].flat()).toHaveLength(verdict.cases);
		if (verdict.cases)
			expect(better.length + same.length + worse.length).toBe(verdict.n);
	}
});
