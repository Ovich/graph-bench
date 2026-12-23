// What a comparison's answers come to, criterion by criterion (node-replay §3 compare, research rec 1): no overall winner.
// A human believes these numbers, so every rule is here:
//  1. a case counts once: the mean of its pairs (or of its samples); cases of one thread, or of one recorded input,
//     count as one, their mean;
//  2. pairwise: each pair is the mean of its picks in both orders, as the second version's share; its win rate over the
//     cases with the t interval of 3, from how far the cases differ, at 95 % or the stricter bar it was drawn with; better
//     only when one half lies outside it, worse already when it does at 95 %;
//  3. single and programmatic: per case, the second version's mean grade (pass rate) minus the first's, with a t interval
//     whose variance is floored (intervals.ts); better only when nothing lies outside it on the other side of 0, worse already when it does not at 95 %;
//  2–3: on fewer than its bar asks (6 at 95 %, contracts' leastCasesAt) a criterion reads "too few cases", its interval
//     still shown (node-replay#D16);
//  4. per-case paired deltas, lowest first, say where it went worse;
//  5. a guardrail is breached when its cases go down clearly more often than up (two-sided sign test, 5 %); else it says
//     what was seen, never "held": no drop, or so many down, and how many would breach it; with no case it is not checked;
//  6. a sample whose replay failed on the version itself counts as the worst there is: its pair lost, the lowest grade, a
//     check failed;
//  7. self-check: pairwise by position consistency (the same pick both ways round), single by test-retest (graded within
//     one point twice); an unmeasured criterion is never failed; its spread, what a version is held to, is 0 ± the t
//     half-width of its counted values about no change (C3-5): the same whichever draw is second, and always holding 0.
import {
	type CaseInterval,
	CONFIDENCE,
	type CriterionStanding,
	type CriterionVerdict,
	type FailsNow,
	type GuardrailState,
	leastCasesAt,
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

/** A self-check holds at this share of agreement; 70 to 90 % is usual for a pairwise judge. */
const POSITION_CONSISTENT_LEAST = 0.7;
const RETEST_WITHIN_ONE_LEAST = 0.8;

type CaseValue = { case: string; delta: number };

/**
 * What a comparison of two versions counts at most, when that is too few for any verdict whatever its judges say: its cases
 * and the threads they are from.
 */
function tooFewOf({
	pairs,
	threads,
	selfCheck,
	least,
}: ComparisonSetup): { cases: number; n: number; needed: number } | undefined {
	const names = [...new Set(pairs.map((pair) => pair.case))];
	const n = new Set(names.map((name) => threads[name])).size;
	return !selfCheck && n < Math.min(least, leastCasesAt(CONFIDENCE))
		? { cases: names.length, n, needed: least }
		: undefined;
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
 * The counted cases' interval and what it says. "Better" must pass the comparison's own bar, stricter at each repeat or
 * look; "worse" stands at the usual 95 % whatever the bar, so judging again never washes it away: the interval shown is
 * the one that says so.
 */
function readAt(
	{ confidence, least }: ComparisonSetup,
	counted: readonly number[],
	even: number,
	intervalAt: (confidence: number) => CaseInterval,
): { interval: CaseInterval; standing: CriterionStanding } {
	const strict = intervalAt(confidence);
	const usual = intervalAt(CONFIDENCE);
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

/** What one question's verdict is read from: its pairs, its answers, the files' items. */
export interface QuestionAnswers {
	setup: ComparisonSetup;
	question: RubricCriterion;
	judgements: JudgementRecord[];
}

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
		...(read ? { winRate: read.interval, standing: read.standing } : {}),
		...(setup.selfCheck && counted.length
			? { spread: winRateBandOf(counted, setup.confidence) }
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

function gradedVerdict(input: QuestionAnswers) {
	const values = sampleValues(input, false);
	const { deltas, sides } = sideDeltas(input.setup, (sample) =>
		values.get(sample),
	);
	const counted = countedOf(input.setup, deltas);
	const { grader } = input.question;
	const reach = valueReachOf(grader);
	const held = (bound: number) =>
		Number.isFinite(bound) ? Math.max(-reach, Math.min(reach, bound)) : bound;
	const read = counted.length
		? readAt(input.setup, counted, 0, (confidence) => {
				const { value, low, high } = intervalOf(counted, 1, confidence);
				return { value, low: held(low), high: held(high) };
			})
		: undefined;
	// C3-5: a self-check's band around no change, what a version is held to on this question
	const ownSpread =
		input.setup.selfCheck && counted.length
			? noChangeBandOf(counted, 1, input.setup.confidence)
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
		...(failsNow.length ? { failsNow } : {}),
		...(sides ? { sides } : {}),
		...(read ? { difference: read.interval, standing: read.standing } : {}),
		...(ownSpread
			? { spread: { low: held(ownSpread.low), high: held(ownSpread.high) } }
			: {}),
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

/** Every question's verdict on all the pairs, in their order. */
function verdictsOn(
	setup: ComparisonSetup,
	judgements: readonly JudgementRecord[],
): CriterionVerdict[] {
	const tooFew = tooFewOf(setup);
	return setup.criteria.map((question) => {
		const { name, grader, nodes, guardrail } = question;
		const input = {
			setup,
			question,
			judgements: judgements.filter((each) => each.reading === name),
		};
		const answered = answeredOf(input);
		const { deltas, selfCheck, ...read } = VERDICT_BY_GRADER[grader](
			input,
		) as ReturnType<typeof gradedVerdict> & { identical?: number };
		const counted = countedOf(setup, deltas);
		const identicalCases = identicalCasesOf(input);
		const moved = {
			up: counted.filter((delta) => delta > 0).length,
			down: counted.filter((delta) => delta < 0).length,
		};
		return {
			reading: name,
			grader,
			nodes,
			answered,
			n: counted.length,
			cases: deltas.length,
			needed: setup.least,
			moved,
			standing: "not judged yet" as CriterionStanding,
			// nothing read, and nothing that could be
			...(tooFew && !counted.length
				? { ...tooFew, standing: "too few cases" as const }
				: {}),
			// no output of it gives anything: no judge is asked, and none will answer
			...(!answered.of && !counted.length
				? { cases: 0, n: 0, standing: "too few cases" as const }
				: {}),
			...read,
			...(guardrail && !setup.selfCheck
				? guardrailOf(moved, counted.length)
				: {}),
			...(setup.selfCheck ? { selfCheck } : {}),
			...(identicalCases ? { identicalCases } : {}),
			deltas: sortedDeltas(deltas),
		};
	});
}

/** What a judge file's item asks of a pair, the same however often it is handed out (T49): its pair and order, or its samples. */
const askedOfItem = (
	file: ComparisonSetup["files"][number],
	item: ComparisonSetup["files"][number]["items"][number],
): { key: string; pairs?: string[]; samples?: string[] } =>
	"pair" in item
		? {
				key: `${file.reading}\n${item.pair}\n${item.first}`,
				pairs: [item.pair],
			}
		: {
				key: `${file.reading}\n${item.samples.join("\n")}${file.grader === "single" && file.again ? "\nagain" : ""}`,
				samples: item.samples,
			};

/**
 * sequential-testing §2.6: of the conversations a comparison drawn after a wave holds whole (`wave.counted`), those whose
 * every pair is judged on every question: the only ones its verdicts read while the round is not complete.
 */
export function judgedConversationsOf(
	{ wave, pairs, threads, files }: ComparisonSetup,
	judgements: readonly JudgementRecord[],
): string[] {
	const said = new Set(judgements.map((each) => `${each.from}\n${each.item}`));
	const conversationsOf = (asked: ReturnType<typeof askedOfItem>) =>
		pairs
			.filter(
				(pair) =>
					asked.pairs?.includes(pair.id) ||
					asked.samples?.some(
						(sample) => sample === pair.a || sample === pair.b,
					),
			)
			.map((pair) => threads[pair.case] ?? pair.case);
	const items = files.flatMap((file) =>
		file.items.map((item) => ({
			asked: askedOfItem(file, item),
			isAnswered: said.has(`${answersNameOf(file)}\n${item.id}`),
		})),
	);
	const answered = new Set(
		items.filter((each) => each.isAnswered).map((each) => each.asked.key),
	);
	const waiting = new Set(
		items
			.filter((each) => !answered.has(each.asked.key))
			.flatMap((each) => conversationsOf(each.asked)),
	);
	return (wave?.counted ?? []).filter((each) => !waiting.has(each));
}

/** A verdict read on a round's waves so far: never better nor worse, nor a guard breached; under `least`, no interval. */
function partialOf(verdict: CriterionVerdict): CriterionVerdict {
	const { winRate: _, difference: __, ...unread } = verdict;
	const { standing, guardrail } = verdict;
	return {
		...(standing === "too few cases" ? unread : verdict),
		...(standing === "better" || standing === "worse"
			? { standing: "no clear difference" as const }
			: {}),
		...(guardrail === "breached"
			? { guardrail: "drop not clear" as const }
			: {}),
		partial: true,
	};
}

/**
 * Every question's verdict, in their order; drawn after a wave of a round not complete, read on its judged conversations
 * alone, never better or worse (sequential-testing §2.6).
 */
export function verdictsOf(
	setup: ComparisonSetup,
	judgements: readonly JudgementRecord[],
): CriterionVerdict[] {
	if (setup.wave?.complete !== false) return verdictsOn(setup, judgements);
	const counted = new Set(judgedConversationsOf(setup, judgements));
	const read = setup.pairs.filter((pair) =>
		counted.has(setup.threads[pair.case] ?? pair.case),
	);
	const partial = verdictsOn({ ...setup, pairs: read }, judgements).map(
		partialOf,
	);
	// before any conversation of the wave is judged whole, nothing is read yet: not "too few"
	return counted.size
		? partial
		: partial.map((verdict) => ({
				...verdict,
				standing: "not judged yet" as const,
			}));
}

/**
 * T14: each verdict beside the original's own spread on its question, the A/A comparison's band around no change (C3-5,
 * `noChangeBandOf`; never that comparison's interval, centred on its chance mean): a result whose figure lies inside it is
 * what the original against itself gives, so it reads the same, never better or worse. One on too few cases for a result
 * has none to hold to it: it can't tell.
 */
export function heldToSpread(
	verdicts: readonly CriterionVerdict[],
	itself: readonly CriterionVerdict[],
): CriterionVerdict[] {
	return verdicts.map((verdict) => {
		const own = verdict.winRate ?? verdict.difference;
		const aa = itself.find((each) => each.reading === verdict.reading);
		const band = aa?.spread;
		if (
			!own ||
			!band ||
			verdict.standing === "too few cases" ||
			![band.low, band.high].every(Number.isFinite)
		)
			return verdict;
		const spread = { low: band.low, high: band.high };
		const isInside = own.value >= spread.low && own.value <= spread.high;
		return {
			...verdict,
			spread,
			...(isInside &&
			(verdict.standing === "better" || verdict.standing === "worse")
				? { standing: "no clear difference" as const }
				: {}),
			...(isInside ? { withinSpread: true as const } : {}),
		};
	});
}
