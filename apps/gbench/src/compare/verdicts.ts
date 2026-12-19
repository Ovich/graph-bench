// What a comparison's answers come to, criterion by criterion (node-replay §3 compare, research rec 1): no overall winner.
// A human believes these numbers, so every rule is here:
//  1. a case counts once: the mean of its pairs (or of its samples);
//  2. pairwise: each pair is the mean of its picks in both orders, as the second version's share; its win rate over the
//     cases with the t interval of 3, from how far the cases differ, at 95 % or the stricter bar it was drawn with; better
//     or worse only when one half lies outside it (drawn before: Wilson's, as it was shown then);
//  3. single and programmatic: per case, the second version's mean grade (pass rate) minus the first's, with a t interval
//     whose variance is floored (intervals.ts); better or worse only when nothing lies outside it on the other side of 0;
//  2–3: under 5 cases a criterion reads "too few cases", its interval still shown (node-replay#D16);
//  4. per-case paired deltas, lowest first, say where it went worse;
//  5. a guardrail is breached when its cases go down clearly more often than up (two-sided sign test, 5 %); with no case
//     it is not checked, never held;
//  6. self-check: pairwise by position consistency (the same pick both ways round), single by test-retest (graded within
//     one point twice); an unmeasured criterion is never failed.
import type {
	CaseInterval,
	CriterionStanding,
	CriterionVerdict,
	GuardrailState,
	SelfCheckMeasure,
	ThresholdStanding,
} from "@graph-bench/contracts";
import type { ComparisonSetup, DrawnPair, JudgementRecord } from "../records";
import {
	intervalOf,
	isClearlyMore,
	LEAST_CASES,
	mean,
	wilsonOf,
	winRateOf,
} from "./intervals";
import { answersNameOf } from "./judge-files";
import { type Reading, readingsOf } from "./readings";

/** A self-check holds at this share of agreement; 70 to 90 % is usual for a pairwise judge. */
const POSITION_CONSISTENT_LEAST = 0.7;
const RETEST_WITHIN_ONE_LEAST = 0.8;

const standingAround = (
	interval: CaseInterval,
	even: number,
	cases: number,
): CriterionStanding =>
	cases < LEAST_CASES
		? "too few cases"
		: interval.low > even
			? "better"
			: interval.high < even
				? "worse"
				: "no clear difference";

const guardrailOf = (deltas: readonly { delta: number }[]): GuardrailState => {
	if (!deltas.length) return "not checked";
	const down = deltas.filter(({ delta }) => delta < 0).length;
	const up = deltas.filter(({ delta }) => delta > 0).length;
	return isClearlyMore(down, up) ? "breached" : "held";
};

const agreementState = (
	agreement: { count: number; of: number },
	least: number,
): SelfCheckMeasure["state"] =>
	!agreement.of
		? "unmeasured"
		: agreement.count / agreement.of >= least
			? "holds"
			: "fails";

/** What one reading's verdict is read from: its pairs, its answers, the files' items. */
export interface ReadingAnswers {
	setup: ComparisonSetup;
	reading: Reading;
	judgements: JudgementRecord[];
}

const sortedDeltas = (deltas: { case: string; delta: number }[]) =>
	deltas.sort(
		(one, other) =>
			one.delta - other.delta || one.case.localeCompare(other.case),
	);

const filesOf = ({ setup, reading }: ReadingAnswers) =>
	setup.files.filter((file) => file.reading === reading.key);

const answeredOf = (input: ReadingAnswers) => {
	const answered = new Set(
		input.judgements
			.filter((each) => each.from !== "settled" && each.from !== "checks")
			.map((each) => `${each.from}\n${each.item}`),
	);
	const files = filesOf(input);
	return {
		count: files.reduce(
			(sum, file) =>
				sum +
				file.items.filter((item) =>
					answered.has(`${answersNameOf(file)}\n${item.id}`),
				).length,
			0,
		),
		of: files.reduce((sum, file) => sum + file.items.length, 0),
	};
};

/** Per case, the mean of each side's values over its pairs' samples, and their difference. */
function sideDeltas(
	pairs: readonly DrawnPair[],
	sampleValueOf: (sample: string) => number | undefined,
): {
	deltas: { case: string; delta: number }[];
	sides?: { a: number; b: number };
} {
	const all = { a: [] as number[], b: [] as number[] };
	const deltas = [...Map.groupBy(pairs, (pair) => pair.case)].flatMap(
		([of, held]) => {
			const side = (which: "a" | "b") =>
				held.flatMap((pair) => {
					const value = sampleValueOf(pair[which]);
					return value === undefined ? [] : [value];
				});
			const a = side("a");
			const b = side("b");
			all.a.push(...a);
			all.b.push(...b);
			return a.length && b.length
				? [{ case: of, delta: mean(b) - mean(a) }]
				: [];
		},
	);
	return {
		deltas,
		...(all.a.length && all.b.length
			? { sides: { a: mean(all.a), b: mean(all.b) } }
			: {}),
	};
}

function thresholdOf(
	reading: Reading,
	values: { a: number[]; b: number[] },
): CriterionVerdict["threshold"] {
	const { threshold, grader } = reading.criterion;
	if (!threshold) return undefined;
	const bar = grader === "programmatic" ? 1 : threshold.min;
	// nothing graded on a side is no standing yet, never below the bar
	if (bar === undefined || !values.a.length || !values.b.length)
		return undefined;
	const standing = (held: number[]): ThresholdStanding =>
		held.filter((value) => value >= bar).length / held.length >= threshold.share
			? "meets"
			: "below bar";
	return { a: standing(values.a), b: standing(values.b) };
}

/** Each pair's pairwise answers on this reading, as the first version's share (both orders, or a settled tie), by pair id. */
export function pairSharesOf(input: ReadingAnswers): Map<string, number[]> {
	const itemPair = new Map(
		filesOf(input).flatMap((file) =>
			file.grader === "pairwise"
				? file.items.map(
						(item) =>
							[`${answersNameOf(file)}\n${item.id}`, item.pair] as const,
					)
				: [],
		),
	);
	const byPair = new Map<string, number[]>();
	for (const each of input.judgements) {
		const pair =
			each.from === "settled"
				? each.item
				: itemPair.get(`${each.from}\n${each.item}`);
		if (pair) byPair.set(pair, [...(byPair.get(pair) ?? []), each.value]);
	}
	return byPair;
}

function pairwiseVerdict(input: ReadingAnswers) {
	const { setup } = input;
	const settled = new Set(
		input.judgements
			.filter((each) => each.from === "settled")
			.map((each) => each.item),
	);
	// NEW-19: every pair identical: tied, read by no judge, so no win rate and no interval
	if (setup.pairs.length && setup.pairs.every((pair) => settled.has(pair.id)))
		return {
			deltas: [...new Set(setup.pairs.map((pair) => pair.case))].map((of) => ({
				case: of,
				delta: 0,
			})),
			identical: setup.pairs.length,
			standing: "tied" as const,
		};
	const byPair = pairSharesOf(input);
	const deltas = [
		...Map.groupBy(
			setup.pairs.filter((pair) => byPair.has(pair.id)),
			(pair) => pair.case,
		),
	].map(([of, held]) => ({
		case: of,
		// the second version's share, as −1 to 1
		delta:
			2 * (1 - mean(held.map((pair) => mean(byPair.get(pair.id) ?? [])))) - 1,
	}));
	const winRate = deltas.length
		? setup.winRateBy === "spread"
			? winRateOf(
					deltas.map(({ delta }) => delta),
					setup.confidence,
				)
			: wilsonOf(
					deltas.map(({ delta }) => (delta + 1) / 2),
					setup.confidence,
				)
		: undefined;
	const twice = [...byPair.values()].filter((values) => values.length === 2);
	const agreement = {
		count: twice.filter(([first, second]) => first === second).length,
		of: twice.length,
	};
	return {
		deltas,
		...(winRate
			? {
					winRate,
					standing: standingAround(winRate, 0.5, deltas.length),
				}
			: {}),
		selfCheck: {
			measure: "position consistency" as const,
			agreement,
			state: agreementState(agreement, POSITION_CONSISTENT_LEAST),
		},
	};
}

/** Each sample's value on this reading: a single grade of the first grading (`isAgain`: of the second), or a check's pass. */
export function sampleValues(
	input: ReadingAnswers,
	isAgain: boolean,
): Map<string, number> {
	const { judgements } = input;
	if (input.reading.criterion.grader === "programmatic")
		return new Map(
			judgements
				.filter((each) => each.from === "checks")
				.map((each) => [each.item, each.value]),
		);
	const values = new Map<string, number>();
	for (const file of filesOf(input)) {
		if (file.grader !== "single" || Boolean(file.again) !== isAgain) continue;
		const from = answersNameOf(file);
		const graded = new Map(
			judgements
				.filter((each) => each.from === from)
				.map((each) => [each.item, each.value]),
		);
		for (const item of file.items) {
			const grade = graded.get(item.id);
			if (grade !== undefined)
				for (const sample of item.samples) values.set(sample, grade);
		}
	}
	return values;
}

function gradedVerdict(input: ReadingAnswers) {
	const values = sampleValues(input, false);
	const { deltas, sides } = sideDeltas(input.setup.pairs, (sample) =>
		values.get(sample),
	);
	const difference = deltas.length
		? intervalOf(
				deltas.map(({ delta }) => delta),
				1,
				input.setup.confidence,
			)
		: undefined;
	const sideValues = (which: "a" | "b") =>
		[...new Set(input.setup.pairs.map((pair) => pair[which]))].flatMap(
			(sample) => {
				const value = values.get(sample);
				return value === undefined ? [] : [value];
			},
		);
	const again = sampleValues(input, true);
	const twice = [...again].flatMap(([sample, grade]) => {
		const first = values.get(sample);
		return first === undefined ? [] : [Math.abs(first - grade)];
	});
	const agreement = {
		count: twice.filter((apart) => apart <= 1).length,
		of: twice.length,
	};
	return {
		deltas,
		...(sides ? { sides } : {}),
		...(difference
			? {
					difference,
					standing: standingAround(difference, 0, deltas.length),
				}
			: {}),
		threshold: thresholdOf(input.reading, {
			a: sideValues("a"),
			b: sideValues("b"),
		}),
		selfCheck: {
			measure: "test-retest" as const,
			...(input.reading.criterion.grader === "single" ? { agreement } : {}),
			state:
				input.reading.criterion.grader === "single"
					? agreementState(agreement, RETEST_WITHIN_ONE_LEAST)
					: ("unmeasured" as const),
		},
	};
}

const VERDICT_BY_GRADER = {
	pairwise: pairwiseVerdict,
	single: gradedVerdict,
	programmatic: gradedVerdict,
} as const;

/** Every reading's verdict, in the rubric's order. */
export function verdictsOf(
	setup: ComparisonSetup,
	judgements: readonly JudgementRecord[],
): CriterionVerdict[] {
	return readingsOf(setup.criteria).map((reading) => {
		const input = {
			setup,
			reading,
			judgements: judgements.filter((each) => each.reading === reading.key),
		};
		const { deltas, selfCheck, ...read } = VERDICT_BY_GRADER[
			reading.criterion.grader
		](input) as ReturnType<typeof gradedVerdict> & {
			identical?: number;
		};
		const { threshold, ...rest } = read as typeof read & {
			threshold?: CriterionVerdict["threshold"];
		};
		return {
			reading: reading.key,
			criterion: reading.criterion.name,
			grader: reading.criterion.grader,
			nodes: reading.nodes,
			answered: answeredOf(input),
			n: deltas.length,
			standing: "not judged yet" as CriterionStanding,
			...rest,
			...(threshold ? { threshold } : {}),
			...(reading.isGuardrail && !setup.selfCheck
				? { guardrail: guardrailOf(deltas) }
				: {}),
			...(setup.selfCheck ? { selfCheck } : {}),
			deltas: sortedDeltas(deltas),
		};
	});
}
