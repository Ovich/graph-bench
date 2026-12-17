// What a comparison's picks come to. A human believes these numbers, so every rule is here, and nothing else is:
//  1. a pick is worth 1 to the side it chose, 0 to the other, half to each on a tie;
//  2. several answers to one case are not several witnesses: a case counts once, as the mean of its pairs;
//  3. the result is the mean over the cases, with a t interval: mean ± t × spread between the cases ÷ √cases;
//  4. better or worse only when even (a half) lies outside the interval, and at least 6 cases are not even;
//  5. grades explain and never decide: their differences are worked out the same way, case by case. Two equal replies are
//     a difference of nothing; a pair with an empty reply has no grade and is in none of them;
//  6. what says how a judge leans counts only the pairs a judge read;
//  7. a guardrail holds the winner: paired by case, a side is worse on it when its cases go down clearly more often than up
//     (a two-sided sign test at 5 %); a winner worse on a guardrail is no verdict. A guardrail nothing could be read for is not
//     checked, never passed.
import {
	type Bar,
	type CheckStep,
	type ComparisonNumbers,
	type ComparisonVerdict,
	type Count,
	type CriterionEvidence,
	type CriterionPick,
	type GradeStep,
	type GuardrailWord,
	type Interval,
	leanOf,
	type Side,
	type Threshold,
	type Trust,
} from "@graph-bench/contracts";

/** One pair as it was judged. */
export interface JudgedPair {
	case: string;
	/** Which side the judge was shown first. */
	first: Side;
	/** Absent when no judge gave a usable pick: the pair is left out of every number. */
	better?: Side | "tie";
	/** By criterion, the pairwise judge's pick (criterion-verdicts#D2); absent in files of before, read from the grades. */
	picks?: Record<string, CriterionPick>;
	/** By criterion, the picking judge's; absent for a pair no judge read. */
	grades?: Record<Side, Record<string, number>>;
	/** By criterion graded by a judge of its own, each reply alone; a side it did not grade has none. */
	ownGrades?: Record<Side, Record<string, number>>;
	/** The bench's scripts, by check: pass or fail, null where one could not run. */
	checks?: Record<Side, Record<string, { pass: boolean } | null>>;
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
function byCaseOf<Pair extends Pick<JudgedPair, "case">>(
	pairs: readonly Pair[],
	valueIn: (pair: Pair) => number | undefined,
): number[] {
	const cases = Map.groupBy(
		pairs.flatMap((pair) => {
			const value = valueIn(pair);
			// a grade a judge did not give is no number
			return value === undefined || !Number.isFinite(value)
				? []
				: [{ of: pair.case, value }];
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

/** Each side against a bar: met when its share at the bar reaches the bar's share. */
const barOf = (threshold: Threshold, a: Count, b: Count): Bar => ({
	threshold,
	a,
	b,
	met: {
		a: a.of > 0 && a.count / a.of >= threshold.share,
		b: b.of > 0 && b.count / b.of >= threshold.share,
	},
});

/** A criterion's bar: each side's replies graded `min` or more, of those graded. */
function criterionBar(
	pairs: readonly Pick<JudgedPair, "grades">[],
	name: string,
	threshold: Threshold | undefined,
): { bar?: Bar } {
	if (!threshold || threshold.min === undefined) return {};
	const { min } = threshold;
	const countOn = (side: Side): Count => {
		const grades = pairs.flatMap((pair) => {
			const grade = pair.grades?.[side][name];
			return grade === undefined ? [] : [grade];
		});
		return {
			count: grades.filter((grade) => grade >= min).length,
			of: grades.length,
		};
	};
	return { bar: barOf(threshold, countOn("a"), countOn("b")) };
}

/** Too many pairs without a pick for any verdict. */
export const lacksPicks = (all: readonly Pick<JudgedPair, "better">[]) =>
	all.filter((pair) => !pair.better).length > all.length * NO_PICK_MOST;

/** Two-sided sign test: whether `down` against `up` is clearly more than chance, at 5 %. */
export function isClearlyMore(down: number, up: number): boolean {
	const n = down + up;
	if (down <= up || n === 0) return false;
	let tail = 0;
	let ways = 1;
	for (let k = 0; k <= up; k++) {
		tail += ways;
		ways = (ways * (n - k)) / (k + 1);
	}
	return (2 * tail) / 2 ** n < 0.05;
}

/** The side clearly worse, of per-case differences `a − b`. */
function worseOf(byCase: readonly number[]): Side | undefined {
	const down = byCase.filter((each) => each < 0).length;
	const up = byCase.filter((each) => each > 0).length;
	return isClearlyMore(down, up)
		? "a"
		: isClearlyMore(up, down)
			? "b"
			: undefined;
}

/** A script's pass or fail on both sides, and the side clearly worse on it. */
export function checkStepOf(
	all: readonly Pick<JudgedPair, "case" | "checks">[],
	{ name, guardrail }: { name: string; guardrail?: true },
): CheckStep {
	const marks = all.map((pair) => ({
		pair,
		a: pair.checks?.a[name],
		b: pair.checks?.b[name],
	}));
	const countOn = (side: Side): Count => {
		const held = marks.flatMap((each) => (each[side] ? [each[side].pass] : []));
		return { count: held.filter(Boolean).length, of: held.length };
	};
	const both = marks.filter((each) => each.a && each.b);
	const byCase = byCaseOf(
		both.map((each) => each.pair),
		(pair) =>
			Number(pair.checks?.a[name]?.pass) - Number(pair.checks?.b[name]?.pass),
	);
	const worse = worseOf(byCase);
	return {
		name,
		a: countOn("a"),
		b: countOn("b"),
		...(guardrail ? { guardrail } : {}),
		...(worse ? { worse } : {}),
		byCase: {
			of: byCase.length,
			aLower: byCase.filter((each) => each < 0).length,
			bLower: byCase.filter((each) => each > 0).length,
		},
		unchecked: marks.reduce(
			(sum, each) => sum + Number(!each.a) + Number(!each.b),
			0,
		),
	};
}

/** Each guardrail in a word: a judged criterion's per-case grades, or a script's per-case passes. */
function guardrailsOf(
	pairs: readonly JudgedPair[],
	criteria: readonly { name: string; guardrail?: true }[],
	checks: readonly CheckStep[],
): GuardrailWord[] {
	const judged = criteria.flatMap(({ name, guardrail }): GuardrailWord[] => {
		if (!guardrail) return [];
		const byCase = byCaseOf(pairs, ({ grades, isEqual }) =>
			isEqual
				? 0
				: grades && (grades.a[name] as number) - (grades.b[name] as number),
		);
		if (!byCase.length) return [{ name, by: "judge", state: "not checked" }];
		const worse = worseOf(byCase);
		return [
			worse
				? { name, by: "judge", state: "worse", worse }
				: { name, by: "judge", state: "no worse" },
		];
	});
	const scripted = checks.flatMap(
		({ name, guardrail, worse, a, b }): GuardrailWord[] =>
			!guardrail
				? []
				: !a.of || !b.of
					? [{ name, by: "script", state: "not checked" }]
					: worse
						? [{ name, by: "script", state: "worse", worse }]
						: [{ name, by: "script", state: "no worse" }],
	);
	return [...judged, ...scripted];
}

/** What a finished comparison says; undefined when no pair has a pick. `isShort`: too many sends failed on one side. */
export function numbersOf(
	all: readonly JudgedPair[],
	options: {
		kind: "full" | "look" | "selfCheck" | "imported";
		criteria: readonly string[];
		/** The rubric's guardrails among its criteria. */
		guardrails?: readonly string[];
		/** Its criteria graded by a judge of their own. */
		own?: readonly string[];
		/** A criterion's top grade where it is not 10: 5, by anchors. */
		tops?: Readonly<Record<string, number>>;
		/** The scripts the bench ran on the pairs. */
		scripts?: readonly {
			name: string;
			guardrail?: true;
			threshold?: { share: number };
		}[];
		/** A criterion's bar, by name. */
		thresholds?: Readonly<Record<string, Threshold>>;
		isShort: boolean;
		/** Too many samples of one side were left out. */
		isCut?: boolean;
		/** By criterion, from calibration; absent, `not calibrated`. */
		trust?: Readonly<Record<string, Trust>>;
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
	const openBefore = options.isShort
		? "failed sends"
		: options.isCut
			? "samples left out"
			: lacksPicks(all)
				? "pairs without a pick"
				: uneven < CASES_APART_LEAST
					? "few cases"
					: undefined;
	const isVerdict = options.kind === "full" || options.kind === "imported";
	const checks = (options.scripts ?? []).map((each) => {
		const step = checkStepOf(all, each);
		return each.threshold
			? { ...step, bar: barOf(each.threshold, step.a, step.b) }
			: step;
	});
	// a criterion's numbers read its dedicated judge's grades where it has one, the picking judge's otherwise
	const byCriterion = pairs.map((pair) =>
		pair.ownGrades
			? {
					...pair,
					grades: {
						a: { ...pair.grades?.a, ...pair.ownGrades.a },
						b: { ...pair.grades?.b, ...pair.ownGrades.b },
					},
				}
			: pair,
	);
	const guardrails = guardrailsOf(
		byCriterion,
		options.criteria.map((name) => ({
			name,
			...(options.guardrails?.includes(name)
				? { guardrail: true as const }
				: {}),
		})),
		checks,
	);
	// the winner worse on a guardrail: no verdict
	const winner = found === "better" ? "a" : found === "worse" ? "b" : undefined;
	const guardrailBreached = guardrails.some(
		(guardrail) => guardrail.state === "worse" && guardrail.worse === winner,
	);
	const openFor =
		guardrailBreached && winner ? "worse on a guardrail" : openBefore;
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
	const evidence = criterionEvidence(
		all,
		{
			criteria: options.criteria.map((name) => ({
				name,
				...(options.guardrails?.includes(name)
					? { guardrail: true as const }
					: {}),
				...(options.own?.includes(name) ? { own: true as const } : {}),
			})),
			checks: options.scripts ?? [],
		},
		options.trust,
	);
	return {
		evidence,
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
		criteria:
			graded.length || byCriterion.some((pair) => pair.grades)
				? options.criteria.map((name) => ({
						name,
						...(options.guardrails?.includes(name)
							? { guardrail: true as const }
							: {}),
						...(options.own?.includes(name) ? { own: true as const } : {}),
						...(options.tops?.[name] ? { top: options.tops[name] } : {}),
						...criterionBar(byCriterion, name, options.thresholds?.[name]),
						...stepOf(
							byCriterion,
							(grades) => grades[name] as number,
							T_99,
							isLook,
						),
					}))
				: [],
		...(checks.length ? { checks } : {}),
		...(guardrails.length ? { guardrails } : {}),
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

/** A criterion as the evidence reads it: a guardrail, a single grader's (`own`), or a script. */
interface EvidenceCriterion {
	name: string;
	guardrail?: true;
	own?: true;
}

/** `a`'s pick on a criterion of one pair: the pairwise judge's, else by comparing the grades it has (old files, single graders). */
function pickOn(
	pair: JudgedPair,
	{ name, own }: EvidenceCriterion,
): CriterionPick | undefined {
	if (pair.isEqual) return "tie";
	const picked = own ? undefined : pair.picks?.[name];
	if (picked) return picked;
	const grades = own ? pair.ownGrades : (pair.grades ?? pair.ownGrades);
	const a = grades?.a[name];
	const b = grades?.b[name];
	if (a === undefined || b === undefined) return undefined;
	return a > b ? "a" : a < b ? "b" : "tie";
}

/** `a`'s pass against `b`'s on a script, as a pick; none where either could not run. */
function pickOnCheck(
	pair: JudgedPair,
	name: string,
): CriterionPick | undefined {
	const a = pair.checks?.a[name];
	const b = pair.checks?.b[name];
	if (!a || !b) return undefined;
	return a.pass === b.pass ? "tie" : a.pass ? "a" : "b";
}

const PICK_WORTH: Record<CriterionPick, number> = { a: 1, tie: 0.5, b: 0 };

/** One criterion's evidence from each pair's pick: cases count once, as the mean of their pairs (rule 2). */
function evidenceOf(
	pairs: readonly JudgedPair[],
	criterion: string,
	grader: CriterionEvidence["grader"],
	pickIn: (pair: JudgedPair) => CriterionPick | undefined,
	guardrail: boolean,
	trust: Trust,
): CriterionEvidence {
	const byCase = byCaseOf(pairs, (pair) => {
		const pick = pickIn(pair);
		return pick && PICK_WORTH[pick];
	});
	const share = byCase.length
		? shareOf(byCase)
		: { value: 0.5, low: 0, high: 1 };
	// a guardrail breaks when `a` lost clearly more cases than it won on it (rule 7)
	const worse = worseOf(byCase.map((each) => each - 0.5));
	return {
		criterion,
		grader,
		wins: byCase.filter((each) => each > 0.5).length,
		ties: byCase.filter((each) => each === 0.5).length,
		losses: byCase.filter((each) => each < 0.5).length,
		cases: byCase.length,
		winRate: share.value,
		ci95: [share.low, share.high],
		...(guardrail
			? {
					guardrail: !byCase.length
						? ("not checked" as const)
						: worse === "a"
							? ("breached" as const)
							: ("held" as const),
				}
			: {}),
		trust,
	};
}

/**
 * Each criterion's evidence, `a` against `b` (criterion-verdicts#D1, D3): the rubric's judged criteria, then its scripts.
 * `trust` comes from calibration, by criterion; a criterion it does not name is `not calibrated`.
 */
export function criterionEvidence(
	pairs: readonly JudgedPair[],
	rubric: {
		criteria: readonly EvidenceCriterion[];
		checks?: readonly { name: string; guardrail?: true }[];
	},
	trust: Readonly<Record<string, Trust>> = {},
): CriterionEvidence[] {
	const trustOf = (name: string): Trust => trust[name] ?? "not calibrated";
	return [
		...rubric.criteria.map((criterion) =>
			evidenceOf(
				pairs,
				criterion.name,
				criterion.own ? "single" : "pairwise",
				(pair) => pickOn(pair, criterion),
				Boolean(criterion.guardrail),
				trustOf(criterion.name),
			),
		),
		...(rubric.checks ?? []).map(({ name, guardrail }) =>
			evidenceOf(
				pairs,
				name,
				"script",
				(pair) => pickOnCheck(pair, name),
				Boolean(guardrail),
				trustOf(name),
			),
		),
	];
}

const percent = (share: number): string => `${Math.round(share * 100)}`;

/** A criterion's standing: better or worse when even lies outside its interval, same otherwise; none without a case. */
const standingOf = ({
	cases,
	ci95: [low, high],
}: CriterionEvidence): "better" | "worse" | "same" | undefined =>
	!cases ? undefined : low > 0.5 ? "better" : high < 0.5 ? "worse" : "same";

const ratedOn = (each: CriterionEvidence): string =>
	`${each.criterion} ${percent(each.winRate)} % (${percent(each.ci95[0])}–${percent(each.ci95[1])})${each.trust === "not trusted" ? " (not trusted)" : ""}`;

/**
 * The evidence in one line, the targets first, never a winner (criterion-verdicts#D3):
 * `better on clear 68 % (55–79), fits the posting 61 % (48–73) · same on plain · guardrails held`.
 */
export function evidenceLine(
	evidence: readonly CriterionEvidence[],
	targets: readonly string[] = [],
): string {
	const ordered = [
		...targets.flatMap((name) =>
			evidence.filter((each) => each.criterion === name),
		),
		...evidence.filter((each) => !targets.includes(each.criterion)),
	];
	const named = (standing: "better" | "worse" | "same", rated: boolean) => {
		const held = ordered.filter((each) => standingOf(each) === standing);
		return held.length
			? [
					`${standing} on ${held.map((each) => (rated ? ratedOn(each) : each.criterion)).join(", ")}`,
				]
			: [];
	};
	const unread = ordered
		.filter((each) => !each.cases)
		.map((each) => each.criterion);
	const guarded = ordered.filter((each) => each.guardrail);
	const breached = guarded
		.filter((each) => each.guardrail === "breached")
		.map((each) => each.criterion);
	const unchecked = guarded
		.filter((each) => each.guardrail === "not checked")
		.map((each) => each.criterion);
	const guardrails = !guarded.length
		? []
		: breached.length
			? [`guardrail breached on ${breached.join(", ")}`]
			: unchecked.length
				? [`guardrails not checked on ${unchecked.join(", ")}`]
				: ["guardrails held"];
	// the targets lead: one a target is on comes first, whatever it says
	const leading = targets.length
		? (["better", "worse", "same"] as const).filter((standing) =>
				ordered.some(
					(each) =>
						targets.includes(each.criterion) && standingOf(each) === standing,
				),
			)
		: [];
	const rest = (["better", "worse", "same"] as const).filter(
		(standing) => !leading.includes(standing),
	);
	return [
		...[...leading, ...rest].flatMap((standing) =>
			named(standing, standing !== "same"),
		),
		...(unread.length ? [`not read on ${unread.join(", ")}`] : []),
		...guardrails,
	].join(" · ");
}
