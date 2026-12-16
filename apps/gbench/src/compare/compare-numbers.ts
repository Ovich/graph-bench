// What a comparison's picks come to. A human believes these numbers, so every rule is here, and nothing else is:
//  1. a pick is worth 1 to the side it chose, 0 to the other, half to each on a tie;
//  2. several answers to one case are not several witnesses: a case counts once, as the mean of its pairs;
//  3. the result is the mean over the cases, with a t interval: mean ± t × spread between the cases ÷ √cases;
//  4. better or worse only when even (a half) lies outside the interval, and at least 6 cases are not even;
//  5. grades explain and never decide: their differences are worked out the same way, case by case. Two equal replies are
//     a difference of nothing; a pair with an empty reply has no grade and is in none of them;
//  6. what says how a judge leans counts only the pairs a judge read.
import {
	type ComparisonNumbers,
	type ComparisonVerdict,
	type Count,
	type GradeStep,
	type Interval,
	leanOf,
	type Side,
} from "@graph-bench/contracts";

/** One pair as it was judged. */
export interface JudgedPair {
	case: string;
	/** Which side the judge was shown first. */
	first: Side;
	/** Absent when no judge gave a usable pick: the pair is left out of every number. */
	better?: Side | "tie";
	/** By criterion; absent for a pair no judge read. */
	grades?: Record<Side, Record<string, number>>;
	/** The two replies are the same. */
	isEqual: boolean;
	twice?: true;
	/** How long each reply is, in words. */
	words: Record<Side, number>;
	/** What makes two pairs one in two orders: their answers, whatever the order. Same against same only. */
	answers: string;
}

/** Fewer that agree happen too often by chance: 5 in a row, 1 time in 16. */
const CASES_APART_LEAST = 6;
const NO_PICK_MOST = 0.1;
/** Above it the longer reply wins too often, and the share at similar length is said. */
const LONGER_WINS_MOST = 0.6;
/** Two replies are about as long when the shorter is at least this much of the longer. */
const ALIKE_LEAST = 0.85;

const mean = (values: readonly number[]): number =>
	values.reduce((sum, value) => sum + value, 0) / values.length;

/** Student's t, two sides, for 1 to 30 degrees of freedom; beyond, the value for a very large sample is a little lower. */
const T_95 = [
	12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201,
	2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074,
	2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];
const T_99 = [
	63.657, 9.925, 5.841, 4.604, 4.032, 3.707, 3.499, 3.355, 3.25, 3.169, 3.106,
	3.055, 3.012, 2.977, 2.947, 2.921, 2.898, 2.878, 2.861, 2.845, 2.831, 2.819,
	2.807, 2.797, 2.787, 2.779, 2.771, 2.763, 2.756, 2.75,
];

/** The mean of the cases' values and its interval. One case alone says nothing of the others: no bound. */
export function intervalOf(
	byCase: readonly number[],
	table: readonly number[] = T_95,
): Interval {
	const value = mean(byCase);
	if (byCase.length < 2)
		return {
			value,
			low: Number.NEGATIVE_INFINITY,
			high: Number.POSITIVE_INFINITY,
		};
	const freedom = byCase.length - 1;
	const spread = Math.sqrt(
		byCase.reduce((sum, each) => sum + (each - value) ** 2, 0) / freedom,
	);
	// past the table its last value stays: an interval a little too wide, never too narrow
	const t = table[Math.min(freedom, table.length) - 1] as number;
	const off = (t * spread) / Math.sqrt(byCase.length);
	return { value, low: value - off, high: value + off };
}

/** Each case's mean of what its pairs say; a pair with nothing to say is left out, and a case with none. */
function byCaseOf(
	pairs: readonly JudgedPair[],
	valueIn: (pair: JudgedPair) => number | undefined,
): number[] {
	const cases = Map.groupBy(
		pairs.flatMap((pair) => {
			const value = valueIn(pair);
			return value === undefined ? [] : [{ of: pair.case, value }];
		}),
		(each) => each.of,
	);
	return [...cases.values()].map((held) =>
		mean(held.map(({ value }) => value)),
	);
}

const worthOf = ({ better }: JudgedPair): number | undefined =>
	better === undefined ? undefined : { a: 1, tie: 0.5, b: 0 }[better];

/** The share of the picks `a` has, over the cases. */
function shareOf(byCase: readonly number[]): Interval {
	const all = byCase[0];
	// every case won, or every case lost: their spread is nil and would say "certain" of any few cases. The far end is
	// where that many wins in a row would still happen 1 time in 40.
	if ((all === 1 || all === 0) && byCase.every((each) => each === all)) {
		const far = 0.025 ** (1 / byCase.length);
		return all === 1
			? { value: 1, low: far, high: 1 }
			: { value: 0, low: 0, high: 1 - far };
	}
	const { value, low, high } = intervalOf(byCase);
	return { value, low: Math.max(0, low), high: Math.min(1, high) };
}

/** How far `a` stands from `b` in grade points, over the cases. */
function stepOf(
	pairs: readonly JudgedPair[],
	gradeOf: (grades: Record<string, number>) => number,
	table: readonly number[],
	isLook: boolean,
): GradeStep {
	const sideOf = (side: Side) => (pair: JudgedPair) =>
		pair.grades && gradeOf(pair.grades[side]);
	const byCase = byCaseOf(pairs, ({ grades, isEqual }) =>
		isEqual ? 0 : grades && gradeOf(grades.a) - gradeOf(grades.b),
	);
	const apart = intervalOf(byCase, table);
	const differ = byCase.filter((each) => each !== 0).length;
	return {
		value: apart.value,
		// grades go from 1 to 10: two stand at most 9 apart
		low: Math.max(-9, apart.low),
		high: Math.min(9, apart.high),
		a: mean(byCaseOf(pairs, sideOf("a"))),
		b: mean(byCaseOf(pairs, sideOf("b"))),
		clear:
			!isLook &&
			differ >= CASES_APART_LEAST &&
			(apart.low > 0 || apart.high < 0),
		cases: byCase.length,
		differ,
	};
}

/** A reply's whole grade: the mean of its criteria. */
export const wholeOf = (grades: Record<string, number>): number =>
	mean(Object.values(grades));

const countOf = (held: readonly boolean[]): Count | undefined =>
	held.length
		? { count: held.filter(Boolean).length, of: held.length }
		: undefined;

/** Too many pairs without a pick for any verdict. */
export const lacksPicks = (all: readonly Pick<JudgedPair, "better">[]) =>
	all.filter((pair) => !pair.better).length > all.length * NO_PICK_MOST;

/** What a finished comparison says; undefined when no pair has a pick. `isShort`: too many sends failed on one side. */
export function numbersOf(
	all: readonly JudgedPair[],
	options: {
		kind: "full" | "look" | "selfCheck" | "imported";
		criteria: readonly string[];
		isShort: boolean;
		/** Too many samples of one side were left out. */
		isCut?: boolean;
	},
): ComparisonNumbers | undefined {
	const pairs = all.filter((pair) => pair.better !== undefined);
	if (pairs.length === 0) return undefined;
	const byCase = byCaseOf(pairs, worthOf);
	// a self-check's win rate over the judged cases: a case of identical replies only is a tie nobody judged
	const identical =
		options.kind === "selfCheck"
			? new Set(
					[...Map.groupBy(pairs, (pair) => pair.case)]
						.filter(([, held]) => held.every((pair) => pair.isEqual))
						.map(([of]) => of),
				)
			: new Set();
	const judged = pairs.filter((pair) => !identical.has(pair.case));
	const share = shareOf(
		identical.size && judged.length ? byCaseOf(judged, worthOf) : byCase,
	);
	const uneven = byCase.filter((each) => each !== 0.5).length;
	const noPick = all.length - pairs.length;
	const perCase = new Set(
		[...Map.groupBy(pairs, (pair) => pair.case).values()].map(
			(held) => held.length,
		),
	);
	const found: ComparisonVerdict =
		share.low > 0.5 ? "better" : share.high < 0.5 ? "worse" : "not certain";
	const openFor = options.isShort
		? "failed sends"
		: options.isCut
			? "samples left out"
			: lacksPicks(all)
				? "pairs without a pick"
				: uneven < CASES_APART_LEAST
					? "few cases"
					: undefined;
	const isVerdict = options.kind === "full" || options.kind === "imported";
	const isOpen = !isVerdict || openFor !== undefined;
	const verdict = isOpen ? "not certain" : found;

	const graded = pairs.filter((pair) => pair.grades);
	// a judge outside the bench may give picks alone: what reads the picks reads them all
	const read = options.kind === "imported" ? pairs : graded;
	const chosen = read.filter((pair) => pair.better !== "tie");
	const longer = countOf(
		chosen.flatMap(({ words, better }) =>
			words.a === words.b ? [] : [words.a > words.b === (better === "a")],
		),
	);
	const alike = graded.filter(
		({ words }) =>
			Math.min(words.a, words.b) >= ALIKE_LEAST * Math.max(words.a, words.b),
	);
	const isLook = options.kind === "look";
	const orders = [...Map.groupBy(read, (pair) => pair.answers).values()];
	const second = countOf(chosen.map((pair) => pair.better !== pair.first));
	const consistency =
		options.kind === "selfCheck" || options.kind === "imported"
			? countOf(
					orders.flatMap(([one, other]) =>
						one && other ? [one.better === other.better] : [],
					),
				)
			: undefined;
	const againstGrades = countOf(
		chosen.map(({ grades, better }) => {
			const apart = grades ? wholeOf(grades.a) - wholeOf(grades.b) : 0;
			return better === "a" ? apart < 0 : apart > 0;
		}),
	);
	const equal = pairs.filter((pair) => pair.isEqual).length;
	const twice = pairs.filter((pair) => pair.twice).length;
	const ended = (better: JudgedPair["better"]) =>
		pairs.filter((pair) => pair.better === better).length;
	return {
		verdict,
		found: isLook ? leanOf(share.value) : verdict,
		...(isVerdict && openFor && found !== "not certain" ? { openFor } : {}),
		share,
		cases: byCase.length,
		...(identical.size && judged.length
			? { identicalCases: identical.size }
			: {}),
		uneven,
		...(perCase.size === 1 && !noPick
			? { answersEach: pairs.length / byCase.length }
			: {}),
		pairs: { won: ended("a"), lost: ended("b"), tied: ended("tie"), noPick },
		...(equal ? { equal } : {}),
		...(graded.length ? { grades: stepOf(pairs, wholeOf, T_95, isLook) } : {}),
		criteria: graded.length
			? options.criteria.map((name) => ({
					name,
					...stepOf(pairs, (grades) => grades[name] as number, T_99, isLook),
				}))
			: [],
		words: {
			a: mean(byCaseOf(pairs, (pair) => pair.words.a)),
			b: mean(byCaseOf(pairs, (pair) => pair.words.b)),
		},
		...(longer ? { longer } : {}),
		...(longer && longer.count > LONGER_WINS_MOST * longer.of && alike.length
			? {
					alike: { share: mean(byCaseOf(alike, worthOf)), pairs: alike.length },
				}
			: {}),
		...(againstGrades?.count ? { againstGrades } : {}),
		...(twice ? { pickedTwice: twice } : {}),
		...(second ? { second } : {}),
		...(consistency ? { consistency } : {}),
	};
}
