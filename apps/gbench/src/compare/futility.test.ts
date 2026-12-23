// The futility rule (sequential-testing §2.5) against the verdict itself: over small rounds every completion of what is not
// judged yet is read by verdictsOf and heldToSpread, and the rule never stops where one of them reads better, never calls a
// guard breached where one of them leaves it unbreached. Then its edges, and the spec's §4.0 variants.
import { expect, test } from "bun:test";
import type { CriterionGrader, CriterionVerdict } from "@graph-bench/contracts";
import type { ComparisonSetup, JudgementRecord } from "../records";
import {
	futilityBarOf,
	futilityStopOf,
	isBetterReachable,
	isGuardBreached,
	type QuestionHeld,
} from "./futility";
import { seededRandom } from "./futility-oracle";
import { heldToSpread, verdictsOf } from "./verdicts";

const BAR = { confidence: 0.95, least: 6 };

/** A small round: by conversation, by case, each sample's value on the version (null: not judged yet). */
type Round = (number | null)[][][];

/** The comparison a full completion of a round is: one pair per sample, the case named by conversation and place. */
function setupOf(
	round: Round,
	grader: CriterionGrader,
	guardrail = false,
): ComparisonSetup {
	const caseNames = round.flatMap((cases, i) =>
		cases.map((_, c) => [`t${i}-c${c}`, `t${i}`] as const),
	);
	return {
		experiment: 1,
		a: "original",
		b: "v2",
		selfCheck: false,
		rubric: 1,
		...BAR,
		tried: 1,
		threads: Object.fromEntries(caseNames),
		criteria: [{ name: "q", asks: "?", grader, nodes: ["reply"], guardrail }],
		folder: "",
		pairs: round.flatMap((cases, i) =>
			cases.flatMap((samples, c) =>
				samples.map((_, r) => ({
					id: `t${i}-c${c}-p${r}`,
					case: `t${i}-c${c}`,
					a: `t${i}-c${c}-a${r}`,
					b: `t${i}-c${c}-b${r}`,
				})),
			),
		),
		files: [],
		leftOut: [],
		checksFailed: [],
		readTexts: [],
	} as ComparisonSetup;
}

/**
 * The answers a full completion gives: a pairwise pair's p as the original's share, no judge needed (a drawn answer); a
 * graded sample's grade beside the original's, `original` by case.
 */
function judgementsOf(
	values: number[][][],
	grader: CriterionGrader,
	original: number[][],
): JudgementRecord[] {
	const from = grader === "programmatic" ? "checks" : "failed";
	return values.flatMap((cases, i) =>
		cases.flatMap((samples, c) =>
			samples.flatMap((value, r) =>
				grader === "pairwise"
					? [
							{
								from,
								item: `t${i}-c${c}-p${r}`,
								reading: "q",
								value: (1 - value) / 2,
							},
						]
					: [
							{
								from,
								item: `t${i}-c${c}-a${r}`,
								reading: "q",
								value: original[i]?.[c] ?? 0,
							},
							{ from, item: `t${i}-c${c}-b${r}`, reading: "q", value },
						],
			),
		),
	);
}

/** Every completion of a round, each unknown taking each of `values`. */
function* completionsOf(
	round: Round,
	values: readonly number[],
): Generator<number[][][]> {
	const holes = round.flatMap((cases, i) =>
		cases.flatMap((samples, c) =>
			samples.flatMap((value, r) => (value === null ? [[i, c, r]] : [])),
		),
	);
	const filled = round.map((cases) =>
		cases.map((samples) => samples.map((value) => value ?? 0)),
	);
	const total = values.length ** holes.length;
	for (let index = 0; index < total; index++) {
		let rest = index;
		for (const [i, c, r] of holes as [number, number, number][]) {
			(filled[i]?.[c] as number[])[r] = values[rest % values.length] as number;
			rest = Math.floor(rest / values.length);
		}
		yield filled;
	}
}

const asRead = (
	round: Round,
	grader: CriterionGrader,
	original: number[][],
	spread: CriterionVerdict["winRate"],
	guardrail = false,
) => {
	const itself = spread
		? [
				{
					reading: "q",
					...(grader === "pairwise"
						? { winRate: spread }
						: { difference: spread }),
				} as CriterionVerdict,
			]
		: [];
	return (completion: number[][][]) =>
		heldToSpread(
			verdictsOf(
				setupOf(round, grader, guardrail),
				judgementsOf(completion, grader, original),
			),
			itself,
		)[0];
};

const heldOf = (
	round: Round,
	grader: CriterionGrader,
	original: number[][],
	spread?: { low: number; high: number },
	guardrail = false,
): QuestionHeld => {
	const known = (samples: (number | null)[]) =>
		samples.flatMap((value) => (value === null ? [] : [value]));
	const common = { name: "q", guardrail, ...(spread && { spread }) };
	if (grader === "pairwise")
		return {
			...common,
			grader,
			conversations: round.map((cases) =>
				cases.map((samples) => ({
					pairs: samples.length,
					judged: known(samples),
				})),
			),
		};
	return {
		...common,
		grader,
		conversations: round.map((cases, i) =>
			cases.map((samples, c) => ({
				samples: samples.length,
				grades: known(samples),
				originalMean: original[i]?.[c] ?? 0,
			})),
		),
	};
};

const SCALES: Record<CriterionGrader, number[]> = {
	pairwise: [-1, 0, 1],
	single: [1, 2, 3, 4, 5],
	"yes or no": [0, 1],
	programmatic: [0, 1],
};

/** A random small round: 6–8 conversations of 1–2 cases of 1–3 samples (uneven), at most `holes` unknown, leaning up or down. */
function roundOf(
	random: () => number,
	grader: CriterionGrader,
	holes: number,
): { round: Round; original: number[][] } {
	const scale = SCALES[grader];
	// below 1 the values lean up, above 1 down: 1/8 to 8
	const lean = 2 ** (6 * random() - 3);
	const pick = () =>
		scale[
			Math.min(scale.length - 1, Math.floor(scale.length * random() ** lean))
		] as number;
	let unknown = 0;
	const round = Array.from({ length: 6 + Math.floor(random() * 3) }, () =>
		Array.from({ length: 1 + Math.floor(random() * 2) }, () =>
			Array.from({ length: 1 + Math.floor(random() * 3) }, () => {
				if (unknown < holes && random() < 0.35) {
					unknown++;
					return null;
				}
				return pick();
			}),
		),
	);
	const original = round.map((cases) =>
		// the original leans the other way
		cases.map(
			() =>
				scale[
					Math.min(
						scale.length - 1,
						Math.floor(scale.length * random() ** (1 / lean)),
					)
				] as number,
		),
	);
	return { round, original };
}

/** A spread as its verdict shows it, in the question's units; sometimes none. */
function spreadOf(random: () => number, grader: CriterionGrader) {
	if (random() < 0.4) return undefined;
	const half = random() * (grader === "single" ? 1 : 0.4);
	const centre = (random() - 0.5) * 0.1;
	const delta = { low: centre - half, high: centre + half };
	return grader === "pairwise"
		? {
				value: 0.5 + centre / 2,
				low: (delta.low + 1) / 2,
				high: (delta.high + 1) / 2,
			}
		: { value: centre, ...delta };
}

for (const [grader, holes] of [
	["pairwise", 7],
	["single", 4],
	["yes or no", 8],
	["programmatic", 8],
] as const)
	test(`${grader}: never out of reach where some completion reads better`, () => {
		const random = seededRandom(grader.length * 101);
		let [stops, goes] = [0, 0];
		for (let run = 0; run < 40; run++) {
			const { round, original } = roundOf(random, grader, holes);
			const spread = spreadOf(random, grader);
			const read = asRead(round, grader, original, spread);
			const isReachable = isBetterReachable(
				heldOf(round, grader, original, spread),
				BAR,
			);
			if (isReachable) {
				goes++;
				continue;
			}
			stops++;
			for (const completion of completionsOf(round, SCALES[grader]))
				expect(read(completion)?.standing).not.toBe("better");
		}
		// both sides reached
		expect(stops).toBeGreaterThan(3);
		expect(goes).toBeGreaterThan(3);
	}, 60_000);

for (const [grader, holes] of [
	["pairwise", 3],
	["programmatic", 3],
] as const)
	test(`a ${grader} guard is breached only where every completion breaches it`, () => {
		const random = seededRandom(grader.length * 37);
		let breaches = 0;
		for (let run = 0; run < 200; run++) {
			const { round, original } = roundOf(random, grader, holes);
			const read = asRead(round, grader, original, undefined, true);
			if (!isGuardBreached(heldOf(round, grader, original, undefined, true)))
				continue;
			breaches++;
			for (const completion of completionsOf(round, SCALES[grader]))
				expect(read(completion)?.guardrail).toBe("breached");
		}
		expect(breaches).toBeGreaterThan(2);
	}, 60_000);

/** `n` conversations of one case of one pair, each judged at `p`. */
const judgedPairs = (n: number, p: number): QuestionHeld => ({
	name: "main",
	grader: "pairwise",
	conversations: Array.from({ length: n }, () => [{ pairs: 1, judged: [p] }]),
});

test("fewer conversations than the bar's least: better is out of reach, whatever they say", () => {
	expect(isBetterReachable(judgedPairs(5, 1), BAR)).toBe(false);
	expect(isBetterReachable(judgedPairs(6, 1), BAR)).toBe(true);
	// before wave 0: nothing judged, 7 conversations at a bar asking 8
	const unjudged: QuestionHeld = {
		name: "main",
		grader: "pairwise",
		conversations: Array.from({ length: 7 }, () => [{ pairs: 3, judged: [] }]),
	};
	expect(futilityStopOf([unjudged], { confidence: 0.99, least: 8 })).toEqual({
		why: "futility",
	});
	expect(futilityStopOf([unjudged], BAR)).toBeUndefined();
});

test("no better question: only a guard stops the round", () => {
	const guard = { ...judgedPairs(8, -1), name: "facts", guardrail: true };
	const holding = { ...judgedPairs(8, 1), name: "tone", guardrail: true };
	expect(futilityStopOf([holding], BAR)).toBeUndefined();
	expect(futilityStopOf([holding, guard], BAR)).toEqual({
		why: "guard",
		guard: "facts",
	});
	// a guard veto is said before an out-of-reach better question
	expect(futilityStopOf([judgedPairs(8, -1), guard], BAR)).toEqual({
		why: "guard",
		guard: "facts",
	});
});

test("a guard conversation whose result may still end at 0 counts as one that could go up", () => {
	// 6 down for sure, 1 ending anywhere in −1 to 0: 6 against 1 is not clear at 5 %
	const guard: QuestionHeld = {
		name: "facts",
		grader: "pairwise",
		guardrail: true,
		conversations: [
			...Array.from({ length: 6 }, () => [{ pairs: 1, judged: [-1] }]),
			[{ pairs: 2, judged: [-1] }],
		],
	};
	expect(isGuardBreached(guard)).toBe(false);
});

test("a spread with a bound not finite restricts nothing", () => {
	const strong = judgedPairs(8, 0.9);
	const everywhere = { low: 0, high: 1 };
	expect(isBetterReachable({ ...strong, spread: everywhere }, BAR)).toBe(false);
	expect(
		isBetterReachable(
			{ ...strong, spread: { low: Number.NEGATIVE_INFINITY, high: 1 } },
			BAR,
		),
	).toBe(true);
});

test("uneven pair counts: each case weighs its unknown pairs over its own final count", () => {
	// 6 conversations, one pair of each lost: with 4 pairs a case can still reach +0.5 and read better, with 3 only +1/3
	const lostOnce = (pairs: number[]): QuestionHeld => ({
		name: "main",
		grader: "pairwise",
		conversations: pairs.map((each) => [{ pairs: each, judged: [-1] }]),
	});
	expect(isBetterReachable(lostOnce([4, 4, 4, 4, 4, 4]), BAR)).toBe(true);
	expect(isBetterReachable(lostOnce([3, 3, 3, 3, 3, 3]), BAR)).toBe(false);
	// a conversation's cases count alike, whatever their pair counts: 1 lost of 4 beside 1 lost of 1 reaches −0.25 at most
	const mixed: QuestionHeld = {
		name: "main",
		grader: "pairwise",
		conversations: Array.from({ length: 6 }, () => [
			{ pairs: 4, judged: [-1] },
			{ pairs: 1, judged: [-1] },
		]),
	};
	expect(isBetterReachable(mixed, BAR)).toBe(false);
});

test("graded reaches stay in raw grade units: one grade point counts as 1, not as a share of the scale", () => {
	// 1 to 5: 6 conversations a point up, all known: reads better; the same in yes-or-no units would be past its reach
	const up: QuestionHeld = {
		name: "clarity",
		grader: "single",
		conversations: Array.from({ length: 6 }, (_, i) => [
			{ samples: 1, grades: [4 + (i % 2)], originalMean: 3 },
		]),
	};
	expect(isBetterReachable(up, BAR)).toBe(true);
	// unknown grades range over 1..5: three unknown samples of 6 conversations can still reach better
	const open: QuestionHeld = {
		...up,
		conversations: Array.from({ length: 6 }, () => [
			{ samples: 3, grades: [2], originalMean: 3 },
		]),
	};
	expect(isBetterReachable(open, BAR)).toBe(true);
	expect(
		isBetterReachable(
			{
				...open,
				conversations: Array.from({ length: 6 }, () => [
					{ samples: 3, grades: [1, 1], originalMean: 3 },
				]),
			},
			BAR,
		),
	).toBe(false);
});

test("the bar is the lower of the wave comparison's and one recomputed now", () => {
	expect(
		futilityBarOf(
			{ confidence: 0.975, least: 7 },
			{ confidence: 0.9875, least: 8 },
		),
	).toEqual({ confidence: 0.975, least: 7 });
	expect(
		futilityBarOf(
			{ confidence: 0.9875, least: 8 },
			{ confidence: 0.95, least: 6 },
		),
	).toEqual({ confidence: 0.95, least: 6 });
});

// §4.0's model: 7 conversations of 3·3·3·4·2·3·3 cases, 3 pairs each, the main question pairwise, its noise band −22 to
// +24. Waves: 0 the first pair of each conversation's first case; 1 conversations 0–2; 2: 3–4; 3: 5–6. Each variant's
// per-pair p by conversation, case, pair, chosen to give §4.0's tallies (sequential-testing #D19):
const SHOP_WAVES = [
	[0, 1, 2],
	[3, 4],
	[5, 6],
];
const SHOP_SPREAD = { low: (1 - 0.22) / 2, high: (1 + 0.24) / 2 };
const SHOP = {
	// wave 0 won 1 of 7; wave 1 won 1 of 3, its 9 cases 5 worse · 1 same · 3 better
	A: [
		[
			[1, 1, 1],
			[1, 0, 1],
			[-1, -1, 0],
		],
		[
			[-1, -1, -1],
			[0, 0, 0],
			[1, 1, -1],
		],
		[
			[-1, -1, -1],
			[-1, -1, 0],
			[-1, 1, -1],
		],
		[
			[-1, -1, -1],
			[-1, -1, -1],
			[-1, -1, -1],
			[-1, -1, -1],
		],
		[
			[-1, -1, -1],
			[-1, -1, -1],
		],
		[
			[0, -1, -1],
			[-1, -1, -1],
			[-1, -1, -1],
		],
		[
			[-1, -1, -1],
			[-1, -1, -1],
			[-1, -1, -1],
		],
	],
	// wave 0 won 6 of 7; wave 1 won 3 of 3, its 9 cases all better
	B: [
		[
			[1, 1, 1],
			[1, 1, 0],
			[1, 0, 1],
		],
		[
			[1, 1, 1],
			[1, 0, 0],
			[1, 1, 1],
		],
		[
			[1, 1, 0],
			[1, 1, 1],
			[0, 1, 1],
		],
		[
			[1, 1, 1],
			[1, 0, 1],
			[1, 1, 1],
			[1, 1, 0],
		],
		[
			[1, 1, 1],
			[0, 1, 1],
		],
		[
			[-1, 1, 1],
			[1, 1, 1],
			[1, 0, 1],
		],
		[
			[1, 1, 1],
			[1, 1, 1],
			[1, 1, 0],
		],
	],
	// wave 0 won 6 of 7; waves 1–2 won 3 of 3 and 2 of 2; wave 3 won 1 of 2; 21 cases 1 worse · 1 same · 19 better
	C: [
		[
			[1, 1, 1],
			[1, 1, 0],
			[1, 0, 1],
		],
		[
			[1, 1, 1],
			[1, 0, 0],
			[1, 1, 1],
		],
		[
			[1, 1, 0],
			[1, 1, 1],
			[0, 1, 1],
		],
		[
			[1, 1, 1],
			[1, 0, 1],
			[1, 1, 1],
			[1, 1, 0],
		],
		[
			[1, 1, 1],
			[0, 1, 1],
		],
		[
			[1, 1, 1],
			[1, 1, 1],
			[1, 0, 1],
		],
		[
			[-1, -1, 0],
			[0, 0, 0],
			[1, 1, 0],
		],
	],
	// wave 0 won 2 of 7; wave 1 won 1 of 3; wave 2 won 0 of 2; its 15 cases 7 worse · 3 same · 5 better
	v1: [
		[
			[1, 1, 1],
			[1, 1, 0],
			[0, 0, 0],
		],
		[
			[1, 0, 1],
			[-1, -1, 0],
			[-1, 0, -1],
		],
		[
			[0, -1, 0],
			[1, 0, 0],
			[0, 0, 0],
		],
		[
			[-1, -1, -1],
			[-1, -1, 0],
			[1, 0, 0],
			[0, 0, 0],
		],
		[
			[-1, -1, -1],
			[-1, -1, -1],
		],
		[
			[0, 1, 0],
			[1, 1, 1],
			[0, 0, 0],
		],
		[
			[-1, 0, 1],
			[1, 1, 1],
			[0, 0, 1],
		],
	],
};

/** The wave a §4.0 variant's round stops after, or none. */
function stopAfterOf(pairs: number[][][]): number | undefined {
	const judged = pairs.map((cases) =>
		cases.map((each, c) => (c === 0 ? [each[0] as number] : [])),
	);
	for (let wave = 0; wave < SHOP_WAVES.length; wave++) {
		if (wave > 0)
			for (const i of SHOP_WAVES[wave - 1] ?? [])
				judged[i] = (pairs[i] ?? []).map((each) => [...each]);
		const main: QuestionHeld = {
			name: "holds-more-value",
			grader: "pairwise",
			spread: SHOP_SPREAD,
			conversations: judged.map((cases) =>
				cases.map((each) => ({ pairs: 3, judged: each })),
			),
		};
		if (futilityStopOf([main], BAR)) return wave;
	}
	return undefined;
}

test("§4.0: A stops after wave 1, v1 after wave 2, B and C never", () => {
	expect(stopAfterOf(SHOP.A)).toBe(1);
	expect(stopAfterOf(SHOP.v1)).toBe(2);
	expect(stopAfterOf(SHOP.B)).toBeUndefined();
	expect(stopAfterOf(SHOP.C)).toBeUndefined();
	// and C, judged whole, reads better
	const round: Round = SHOP.C;
	const read = asRead(round, "pairwise", [], {
		value: 0.51,
		...SHOP_SPREAD,
	});
	expect(read(SHOP.C)?.standing).toBe("better");
});
