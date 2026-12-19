// What a comparison's answers come to, criterion by criterion (node-replay §3 compare, research rec 1): no overall winner.
// A human believes these numbers, so every rule is here:
//  1. a case counts once: the mean of its pairs (or of its samples); cases of one thread, or of one recorded input,
//     count as one, their mean (drawn before: those of one run);
//  2. pairwise: each pair is the mean of its picks in both orders, as the second version's share; its win rate over the
//     cases with the t interval of 3, from how far the cases differ, at 95 % or the stricter bar it was drawn with; better
//     only when one half lies outside it, worse already when it does at 95 % (drawn before: Wilson's, as it was shown then);
//  3. single and programmatic: per case, the second version's mean grade (pass rate) minus the first's, with a t interval
//     whose variance is floored (intervals.ts); better only when nothing lies outside it on the other side of 0, worse already when it does not at 95 %;
//  2–3: on fewer than its bar asks (6 at 95 %, contracts' leastCasesAt) a criterion reads "too few cases", its interval
//     still shown (node-replay#D16); a comparison drawn before keeps 5, each case counted alone;
//  4. per-case paired deltas, lowest first, say where it went worse;
//  5. a guardrail is breached when its cases go down clearly more often than up (two-sided sign test, 5 %); else it says
//     what was seen, never "held": no drop, or so many down, and how many would breach it; with no case it is not checked;
//  6. a sample whose replay failed on the version itself counts as the worst there is: its pair lost, the lowest grade, a
//     check failed;
//  7. self-check: pairwise by position consistency (the same pick both ways round), single by test-retest (graded within
//     one point twice); an unmeasured criterion is never failed.
import {
	type CaseInterval,
	CONFIDENCE,
	type CriterionStanding,
	type CriterionVerdict,
	type FailsNow,
	type GuardrailState,
	leastCasesAt,
	type SelfCheckMeasure,
	type ThresholdStanding,
	valueReachOf,
} from "@graph-bench/contracts";
import type { ComparisonSetup, JudgementRecord } from "../records";
import {
	breaksFrom,
	intervalOf,
	isClearlyMore,
	mean,
	wilsonOf,
	winRateOf,
} from "./intervals";
import { answersNameOf, isByJudge } from "./judge-files";
import { type Reading, readingsOf } from "./readings";

/** A self-check holds at this share of agreement; 70 to 90 % is usual for a pairwise judge. */
const POSITION_CONSISTENT_LEAST = 0.7;
const RETEST_WITHIN_ONE_LEAST = 0.8;

type CaseValue = { case: string; delta: number };

/** The fewest cases a comparison drawn before its bar named them was read on. */
const OLDER_LEAST = 5;
const leastOf = ({ least = OLDER_LEAST }: ComparisonSetup) => least;

/**
 * What a comparison of two versions counts at most, when that is too few for any verdict whatever its judges say: its cases
 * and the threads they are from. One drawn under older rules is read as it was.
 */
function tooFewOf(
	setup: ComparisonSetup,
): { cases: number; n: number; needed: number } | undefined {
	const { pairs, threads, selfCheck } = setup;
	const names = [...new Set(pairs.map((pair) => pair.case))];
	const n = new Set(names.map((name) => threads?.[name])).size;
	const needed = leastOf(setup);
	return threads && !selfCheck && n < Math.min(needed, leastCasesAt(CONFIDENCE))
		? { cases: names.length, n, needed }
		: undefined;
}

/** What a verdict counts: a value a thread, the mean of its cases'; a case its own where none was kept. */
const countedOf = (
	{ threads, runs }: ComparisonSetup,
	cases: readonly CaseValue[],
): number[] =>
	[
		...Map.groupBy(
			cases,
			(each) => (threads ?? runs)?.[each.case] ?? each.case,
		),
	].map(([, held]) => mean(held.map(({ delta }) => delta)));

/**
 * The counted cases' interval and what it says. "Better" must pass the comparison's own bar, stricter at each repeat or
 * look; "worse" stands at the usual 95 % whatever the bar, so judging again never washes it away: the interval shown is
 * the one that says so.
 */
function readAt(
	setup: ComparisonSetup,
	counted: readonly number[],
	even: number,
	intervalAt: (confidence: number) => CaseInterval,
): { interval: CaseInterval; standing: CriterionStanding } {
	const strict = intervalAt(setup.confidence ?? CONFIDENCE);
	// one drawn before this rule stays as it was read
	const usual = setup.threads ? intervalAt(CONFIDENCE) : strict;
	const least = leastOf(setup);
	if (
		usual.high < even &&
		counted.length >= Math.min(least, leastCasesAt(CONFIDENCE))
	)
		return { interval: usual, standing: "worse" };
	if (counted.length < least)
		return { interval: strict, standing: "too few cases" };
	return {
		interval: strict,
		standing: strict.low > even ? "better" : "no clear difference",
	};
}

/** A guardrail by its counted cases, with how many down would breach it. */
function guardrailOf(
	{ up, down }: CriterionVerdict["moved"],
	n: number,
): Pick<CriterionVerdict, "guardrail" | "breaksFrom"> {
	const least = breaksFrom(n, up);
	const state: GuardrailState = !n
		? "not checked"
		: isClearlyMore(down, up)
			? "breached"
			: breaksFrom(n, 0) === undefined
				? "cannot break"
				: down
					? "drop not clear"
					: "no drop seen";
	return { guardrail: state, ...(least ? { breaksFrom: least } : {}) };
}

/** Every case a check passed more often on the first version's samples than on the second's. */
function failsNowOf(
	{ pairs }: ComparisonSetup,
	passOf: (sample: string) => number | undefined,
): FailsNow[] {
	return [...Map.groupBy(pairs, (pair) => pair.case)].flatMap(([of, held]) => {
		const [before, now] = (["a", "b"] as const).map((side) => {
			const passes = [...new Set(held.map((pair) => pair[side]))].flatMap(
				(sample) => passOf(sample) ?? [],
			);
			return {
				share: passes.length ? mean(passes) : undefined,
				text: passes.every((each) => each === 0 || each === 1)
					? `${passes.filter(Boolean).length}/${passes.length}`
					: `${Math.round(100 * mean(passes))} %`,
			};
		});
		return before?.share !== undefined &&
			now?.share !== undefined &&
			now.share < before.share
			? [{ case: of, before: before.text, now: now.text }]
			: [];
	});
}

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
			.filter(isByJudge)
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
	setup: ComparisonSetup,
	sampleValueOf: (sample: string) => number | undefined,
): {
	deltas: { case: string; delta: number }[];
	sides?: { a: number; b: number };
} {
	const all = { a: [] as number[], b: [] as number[] };
	const byCase = { a: [] as CaseValue[], b: [] as CaseValue[] };
	const deltas = [...Map.groupBy(setup.pairs, (pair) => pair.case)].flatMap(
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
			if (!a.length || !b.length) return [];
			byCase.a.push({ case: of, delta: mean(a) });
			byCase.b.push({ case: of, delta: mean(b) });
			return [{ case: of, delta: mean(b) - mean(a) }];
		},
	);
	return {
		deltas,
		// the two figures their difference is taken of: counted as it is
		...((setup.threads ?? setup.runs) && deltas.length
			? {
					sides: {
						a: mean(countedOf(setup, byCase.a)),
						b: mean(countedOf(setup, byCase.b)),
					},
				}
			: all.a.length && all.b.length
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
			each.from === "settled" || each.from === "failed"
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
	const counted = countedOf(setup, deltas);
	const read = counted.length
		? readAt(setup, counted, 0.5, (confidence) =>
				setup.winRateBy === "spread"
					? winRateOf(counted, confidence)
					: wilsonOf(
							counted.map((delta) => (delta + 1) / 2),
							confidence,
						),
			)
		: undefined;
	const twice = [...byPair.values()].filter((values) => values.length === 2);
	const agreement = {
		count: twice.filter(([first, second]) => first === second).length,
		of: twice.length,
	};
	return {
		deltas,
		...(read ? { winRate: read.interval, standing: read.standing } : {}),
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
	const values = new Map<string, number>(
		judgements
			.filter((each) => each.from === "failed" && !isAgain)
			.map((each) => [each.item, each.value]),
	);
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
	const { deltas, sides } = sideDeltas(input.setup, (sample) =>
		values.get(sample),
	);
	const counted = countedOf(input.setup, deltas);
	const { grader } = input.reading.criterion;
	const reach = valueReachOf(grader);
	const held = (bound: number) =>
		Number.isFinite(bound) ? Math.max(-reach, Math.min(reach, bound)) : bound;
	const read = counted.length
		? readAt(input.setup, counted, 0, (confidence) => {
				const { value, low, high } = intervalOf(counted, 1, confidence);
				return { value, low: held(low), high: held(high) };
			})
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
	const isByJudge = grader !== "programmatic";
	const agreement = {
		// two grades a point apart agree; a yes and a no never do
		count: twice.filter((apart) => apart <= (grader === "single" ? 1 : 0))
			.length,
		of: twice.length,
	};
	const failsNow =
		!isByJudge && !input.setup.selfCheck
			? failsNowOf(input.setup, (sample) => values.get(sample))
			: [];
	return {
		deltas,
		...(failsNow.length ? { failsNow } : {}),
		...(sides ? { sides } : {}),
		...(read ? { difference: read.interval, standing: read.standing } : {}),
		threshold: thresholdOf(input.reading, {
			a: sideValues("a"),
			b: sideValues("b"),
		}),
		selfCheck: {
			measure: "test-retest" as const,
			...(isByJudge ? { agreement } : {}),
			state: isByJudge
				? agreementState(agreement, RETEST_WITHIN_ONE_LEAST)
				: ("unmeasured" as const),
		},
	};
}

const VERDICT_BY_GRADER = {
	pairwise: pairwiseVerdict,
	single: gradedVerdict,
	"yes or no": gradedVerdict,
	programmatic: gradedVerdict,
} as const;

/** Every reading's verdict, in the rubric's order. */
export function verdictsOf(
	setup: ComparisonSetup,
	judgements: readonly JudgementRecord[],
): CriterionVerdict[] {
	const tooFew = tooFewOf(setup);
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
		const counted = countedOf(setup, deltas);
		const moved = {
			up: counted.filter((delta) => delta > 0).length,
			down: counted.filter((delta) => delta < 0).length,
		};
		return {
			reading: reading.key,
			criterion: reading.criterion.name,
			grader: reading.criterion.grader,
			nodes: reading.nodes,
			answered: answeredOf(input),
			n: counted.length,
			...(setup.runs ? { countedBy: "run" as const } : {}),
			cases: deltas.length,
			needed: leastOf(setup),
			moved,
			standing: "not judged yet" as CriterionStanding,
			// nothing read, and nothing that could be
			...(tooFew && !counted.length
				? { ...tooFew, standing: "too few cases" as const }
				: {}),
			...rest,
			...(setup.threads ? {} : { olderRules: true as const }),
			...(threshold ? { threshold } : {}),
			...(reading.isGuardrail && !setup.selfCheck
				? guardrailOf(moved, counted.length)
				: {}),
			...(setup.selfCheck ? { selfCheck } : {}),
			deltas: sortedDeltas(deltas),
		};
	});
}
