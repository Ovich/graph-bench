// What a comparison's answers come to, criterion by criterion (node-replay §3 compare, research rec 1): no overall winner.
// A human believes these numbers, so every rule is here:
//  1. a case counts once: the mean of its pairs (or of its samples); cases of one thread, or of one recorded input,
//     count as one, their mean;
//  2. pairwise: each pair is the mean of its picks in both orders, as the second version's share, counted once both are
//     in, or on the one it has when the other never comes (SH-13); its win rate over the
//     cases with the t interval of 3, from how far the cases differ, at 95 % or the stricter bar it was drawn with; better
//     only when one half lies outside it, worse already when it does at 95 %;
//  3. single and programmatic: per case, the second version's mean grade (pass rate) minus the first's, with a t interval
//     whose variance is floored (intervals.ts); better only when nothing lies outside it on the other side of 0, worse already when it does not at 95 %;
//  2–3: on fewer than six a criterion reads "too few cases", told by how many of its replays went better and worse
//     (runs-cases-waves#D7); from the sixth, by its interval alone;
//  a case picked by name counts in none of it: its replays are told beside (runs-cases-waves#D5);
//  4. per-case paired deltas, lowest first, say where it went worse;
//  5. a guardrail is breached when its cases go down clearly more often than up (two-sided sign test, 5 %); else it says
//     what was seen, never "held": no drop, or so many down, and how many would breach it; with no case it is not checked;
//  6. a sample whose replay failed on the version itself counts as the worst there is: its pair lost, the lowest grade, a
//     check failed;
//  7. self-check: pairwise by position consistency (the same pick both ways round), single by test-retest (graded within
//     one point twice); an unmeasured criterion is never failed; its spread, drawn beside a version's interval and deciding
//     nothing (runs-cases-waves#D15), is 0 ± the t half-width of its counted values about no change (C3-5): the same
//     whichever draw is second, always holding 0, narrowed to as many replays as that version has.
import {
	type CaseInterval,
	CONFIDENCE,
	type CriterionStanding,
	type CriterionVerdict,
	type FailsNow,
	type GuardrailState,
	type OwnAnswers,
	type ReplaysWent,
	type RubricCriterion,
	type SelfCheckMeasure,
	valueReachOf,
} from "@graph-bench/contracts";
import type { ComparisonSetup, JudgementRecord } from "../records";
import {
	breaksFrom,
	intervalOf,
	isClearlyMore,
	mean,
	noChangeBandOf,
	winRateBandOf,
	winRateOf,
} from "./intervals";
import { answersNameOf, isByJudge } from "./judge-files";
import { CONVERSATIONS_LEAST } from "./settles";

/** A self-check holds at this share of agreement; 70 to 90 % is usual for a pairwise judge. */
const POSITION_CONSISTENT_LEAST = 0.7;
const RETEST_WITHIN_ONE_LEAST = 0.8;

type CaseValue = { case: string; delta: number };

/** The pairs a verdict counts, and those of the cases picked by name, told beside it. */
export function countedApart<Of extends { case: string }>(
	{ picked = [] }: Pick<ComparisonSetup, "picked">,
	pairs: readonly Of[],
): { counted: Of[]; picked: Of[] } {
	const isPicked = (pair: Of) => picked.includes(pair.case);
	return {
		counted: pairs.filter((pair) => !isPicked(pair)),
		picked: pairs.filter(isPicked),
	};
}

/** What a verdict counts: a value a thread, the mean of its cases'. */
const countedOf = (
	{ threads }: ComparisonSetup,
	cases: readonly CaseValue[],
): number[] =>
	[...Map.groupBy(cases, (each) => threads[each.case])].map(([, held]) =>
		mean(held.map(({ delta }) => delta)),
	);

/**
 * The counted cases' interval and what it says, from the sixth. "Better" must pass the comparison's own bar, stricter at
 * each repeat or look; "worse" stands at the usual 95 % whatever the bar, so judging again never washes it away: the interval shown is
 * the one that says so.
 */
function readAt(
	{ confidence }: ComparisonSetup,
	counted: readonly number[],
	even: number,
	intervalAt: (confidence: number) => CaseInterval,
): { interval: CaseInterval; standing: CriterionStanding } {
	const strict = intervalAt(confidence);
	if (counted.length < CONVERSATIONS_LEAST)
		return { interval: strict, standing: "too few cases" };
	const usual = intervalAt(CONFIDENCE);
	if (usual.high < even) return { interval: usual, standing: "worse" };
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

/** What one question's verdict is read from: its pairs, its answers, the files' items. */
export interface QuestionAnswers {
	setup: ComparisonSetup;
	question: RubricCriterion;
	judgements: JudgementRecord[];
	/** The judge files whose answers are still to come, by path; none said, none is. */
	filesToCome?: ReadonlySet<string>;
}

/** Which way each replay went, from how far it moved from the one it is paired with. */
const replaysWentOf = (moves: readonly number[]): ReplaysWent => ({
	better: moves.filter((move) => move > 0).length,
	same: moves.filter((move) => move === 0).length,
	worse: moves.filter((move) => move < 0).length,
});

const sortedDeltas = (deltas: { case: string; delta: number }[]) =>
	deltas.sort(
		(one, other) =>
			one.delta - other.delta || one.case.localeCompare(other.case),
	);

const filesOf = ({ setup, question }: QuestionAnswers) =>
	setup.files.filter((file) => file.reading === question.name);

const answeredOf = (input: QuestionAnswers) => {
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
			if (!a.length || !b.length) return [];
			byCase.a.push({ case: of, delta: mean(a) });
			byCase.b.push({ case: of, delta: mean(b) });
			return [{ case: of, delta: mean(b) - mean(a) }];
		},
	);
	return {
		deltas,
		// the two figures their difference is taken of: counted as it is
		...(deltas.length
			? {
					sides: {
						a: mean(countedOf(setup, byCase.a)),
						b: mean(countedOf(setup, byCase.b)),
					},
				}
			: {}),
	};
}

/** Each pair's pairwise answers on this reading, as the first version's share (both orders, or a settled tie), by pair id. */
export function pairSharesOf(input: QuestionAnswers): Map<string, number[]> {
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

/** The pairs whose other order is still to come: one order alone counts nothing, a tie or not (SH-13). */
function pairsToCome(input: QuestionAnswers): Set<string> {
	const { filesToCome, judgements } = input;
	if (!filesToCome?.size) return new Set();
	const answered = new Set(
		judgements.map((each) => `${each.from}\n${each.item}`),
	);
	return new Set(
		filesOf(input)
			.filter(({ path }) => filesToCome.has(path))
			.flatMap((file) =>
				file.grader === "pairwise"
					? file.items
							.filter(
								({ id }) => !answered.has(`${answersNameOf(file)}\n${id}`),
							)
							.map(({ pair }) => pair)
					: [],
			),
	);
}

/**
 * C3-2-13: the cases whose every pair gave the same output on both sides on this question: a pairwise pair settled so, or
 * a graded pair's two samples read as one reply. Undefined where none is, or on a version compared with itself.
 */
function identicalCasesOf(
	input: QuestionAnswers,
): { count: number; of: number } | undefined {
	const { setup } = input;
	if (setup.selfCheck || setup.a === setup.b) return undefined;
	const settled = new Set(
		input.judgements
			.filter((each) => each.from === "settled")
			.map((each) => each.item),
	);
	const readAsOne = filesOf(input).flatMap((file) =>
		file.grader === "single" && !file.again
			? file.items.map((item) => new Set(item.samples))
			: [],
	);
	const isIdentical = (pair: (typeof setup.pairs)[number]) =>
		settled.has(pair.id) ||
		readAsOne.some((samples) => samples.has(pair.a) && samples.has(pair.b));
	const byCase = Map.groupBy(setup.pairs, (pair) => pair.case);
	const count = [...byCase.values()].filter((pairs) =>
		pairs.every(isIdentical),
	).length;
	return count ? { count, of: byCase.size } : undefined;
}

function pairwiseVerdict(input: QuestionAnswers) {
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
			replayMoves: setup.pairs.map(() => 0),
			identical: setup.pairs.length,
			standing: "tied" as const,
		};
	const byPair = pairSharesOf(input);
	for (const pair of pairsToCome(input)) byPair.delete(pair);
	const replayMoves = setup.pairs.flatMap((pair) => {
		const shares = byPair.get(pair.id);
		return shares ? [1 - 2 * mean(shares)] : [];
	});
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
				winRateOf(counted, confidence),
			)
		: undefined;
	const twice = [...byPair.values()].filter((values) => values.length === 2);
	const agreement = {
		count: twice.filter(([first, second]) => first === second).length,
		of: twice.length,
	};
	return {
		deltas,
		replayMoves,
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
	input: QuestionAnswers,
	isAgain: boolean,
): Map<string, number> {
	const { judgements } = input;
	if (input.question.grader === "programmatic")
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

/** A bound no further than the grader's values reach. */
const withinReach = (grader: RubricCriterion["grader"]) => {
	const reach = valueReachOf(grader);
	return (bound: number) =>
		Number.isFinite(bound) ? Math.max(-reach, Math.min(reach, bound)) : bound;
};

/** What each replay was first answered, those of one that crashed left out: nobody judged it. */
function firstAnswersOf(input: QuestionAnswers): number[] {
	const crashed = new Set(
		input.judgements
			.filter((each) => each.from === "failed")
			.map((each) => each.item),
	);
	return [...sampleValues(input, false)].flatMap(([sample, value]) =>
		crashed.has(sample) ? [] : [value],
	);
}

/** Of the replays judged on a yes or no question, those that are a yes. */
function yesOf(input: QuestionAnswers): { count: number; of: number } {
	const answers = firstAnswersOf(input);
	return {
		count: answers.filter((value) => value === 1).length,
		of: answers.length,
	};
}

/** What a version against itself answered on each question that compares no two sides, on the answers there are. */
export function ownAnswersOf(
	setup: ComparisonSetup,
	judgements: readonly JudgementRecord[],
): Record<string, OwnAnswers> {
	return Object.fromEntries(
		setup.criteria.flatMap((question): [string, OwnAnswers][] => {
			const { name, grader } = question;
			const answers = firstAnswersOf({
				setup,
				question,
				judgements: judgements.filter((each) => each.reading === name),
			});
			if (grader === "pairwise" || !answers.length) return [];
			const of = answers.length;
			// a check may give a share between the two: no count of passes says it
			const isYesOrNo =
				grader !== "single" &&
				answers.every((each) => each === 0 || each === 1);
			return [
				[
					name,
					isYesOrNo
						? { yes: answers.filter(Boolean).length, of }
						: { mean: mean(answers), of },
				],
			];
		}),
	);
}

function gradedVerdict(input: QuestionAnswers) {
	const values = sampleValues(input, false);
	const { deltas, sides } = sideDeltas(input.setup, (sample) =>
		values.get(sample),
	);
	const counted = countedOf(input.setup, deltas);
	const { grader } = input.question;
	const held = withinReach(grader);
	const replayMoves = input.setup.pairs.flatMap((pair) => {
		const [a, b] = [values.get(pair.a), values.get(pair.b)];
		return a === undefined || b === undefined ? [] : [b - a];
	});
	const read = counted.length
		? readAt(input.setup, counted, 0, (confidence) => {
				const { value, low, high } = intervalOf(counted, 1, confidence);
				return { value, low: held(low), high: held(high) };
			})
		: undefined;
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
		replayMoves,
		...(failsNow.length ? { failsNow } : {}),
		...(sides ? { sides } : {}),
		...(read ? { difference: read.interval, standing: read.standing } : {}),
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

/** Every question's verdict, in their order. */
export function verdictsOf(
	setup: ComparisonSetup,
	judgements: readonly JudgementRecord[],
	filesToCome: ReadonlySet<string> = new Set(),
): CriterionVerdict[] {
	const held = verdictsKept.get(judgements);
	const toCome = [...filesToCome].join("\n");
	if (held?.setup === setup && held.toCome === toCome) return held.verdicts;
	const verdicts = verdictsWorkedOut(setup, judgements, filesToCome);
	verdictsKept.set(judgements, { setup, toCome, verdicts });
	return verdicts;
}

/** The verdicts last worked out of the answers read: the same setup, answers and files to come, kept as read, give the same. */
const verdictsKept = new WeakMap<
	readonly JudgementRecord[],
	{ setup: ComparisonSetup; toCome: string; verdicts: CriterionVerdict[] }
>();

function verdictsWorkedOut(
	whole: ComparisonSetup,
	judgements: readonly JudgementRecord[],
	filesToCome: ReadonlySet<string>,
): CriterionVerdict[] {
	const apart = countedApart(whole, whole.pairs);
	const setup = { ...whole, pairs: apart.counted };
	return setup.criteria.map((question) => {
		const { name, grader, nodes, guardrail } = question;
		const input = {
			setup,
			question,
			judgements: judgements.filter((each) => each.reading === name),
			filesToCome,
		};
		const answered = answeredOf(input);
		const noVerdict = whole.silent?.find((each) => each.reading === name)?.why;
		const readIn = (its: QuestionAnswers) =>
			VERDICT_BY_GRADER[grader](its) as ReturnType<typeof gradedVerdict> & {
				identical?: number;
			};
		const { deltas, replayMoves, selfCheck, ...read } = readIn(input);
		const counted = countedOf(setup, deltas);
		const onPicked = apart.picked.length
			? readIn({ ...input, setup: { ...whole, pairs: apart.picked } })
			: undefined;
		const picked = onPicked?.replayMoves.length
			? {
					...replaysWentOf(onPicked.replayMoves),
					deltas: sortedDeltas(onPicked.deltas),
				}
			: undefined;
		const identicalCases = identicalCasesOf(input);
		const moved = {
			up: counted.filter((delta) => delta > 0).length,
			down: counted.filter((delta) => delta < 0).length,
		};
		const isFew = !setup.selfCheck && counted.length < CONVERSATIONS_LEAST;
		const moves = apart.counted.length ? replayMoves : onPicked?.replayMoves;
		return {
			reading: name,
			grader,
			nodes,
			answered,
			n: counted.length,
			cases: deltas.length,
			needed: CONVERSATIONS_LEAST,
			moved,
			standing: "not judged yet" as CriterionStanding,
			// on picked cases alone, or with every answer in and none of a case counted: no word will come
			...(!counted.length &&
			((picked && !apart.counted.length) || answered.count >= answered.of)
				? { standing: "too few cases" as const }
				: {}),
			...read,
			...(isFew && moves?.length ? { replays: replaysWentOf(moves) } : {}),
			...(picked ? { picked } : {}),
			...(noVerdict ? { noVerdict } : {}),
			...(guardrail && !setup.selfCheck
				? guardrailOf(moved, counted.length)
				: {}),
			...(setup.selfCheck ? { selfCheck } : {}),
			...(setup.selfCheck && grader === "yes or no"
				? { yes: yesOf(input) }
				: {}),
			...(identicalCases ? { identicalCases } : {}),
			deltas: sortedDeltas(deltas),
		};
	});
}

/** The pairs a case has, over those counted. */
export const pairsACase = (setup: ComparisonSetup): number => {
	const { counted } = countedApart(setup, setup.pairs);
	return counted.length / new Set(counted.map((pair) => pair.case)).size;
};

/**
 * T14: each verdict beside the original's own spread on its question, the A/A comparison's band around no change (C3-5,
 * `noChangeBandOf`; never that comparison's interval, centred on its chance mean): drawn, it decides nothing
 * (runs-cases-waves#D15). A mean of more replays moves less by chance: the A/A comparison's `pairsACase`, two replays to a
 * pair, are fewer than a version's, so the band is narrowed to the `replays` a case the verdict has.
 */
export function besideSpread(
	verdicts: readonly CriterionVerdict[],
	itself: {
		setup: ComparisonSetup;
		verdicts: readonly CriterionVerdict[];
	},
	replays: number,
	/** The verdicts' cases: what moves on others is no noise of theirs. */
	cases: ReadonlySet<string>,
): CriterionVerdict[] {
	const narrower = Math.sqrt(replays / pairsACase(itself.setup));
	return verdicts.map((verdict) => {
		const aa = itself.verdicts.find((each) => each.reading === verdict.reading);
		const counted =
			aa &&
			countedOf(
				itself.setup,
				aa.deltas.filter((each) => cases.has(each.case)),
			);
		// one no judge has said anything of has its band too: only few answers have none (runs-cases-waves#D5)
		if (!counted || counted.length < CONVERSATIONS_LEAST || verdict.replays)
			return verdict;
		const { confidence } = itself.setup;
		if (verdict.grader === "pairwise")
			return {
				...verdict,
				spread: winRateBandOf(counted, confidence, narrower),
			};
		const { low, high } = noChangeBandOf(counted, { confidence, narrower });
		const held = withinReach(verdict.grader);
		return { ...verdict, spread: { low: held(low), high: held(high) } };
	});
}
