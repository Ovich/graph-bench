// What a comparison's picks come to, criterion by criterion (criterion-verdicts#D1): there is no overall pick. A human
// believes these numbers, so every rule is here, and nothing else is:
//  1. on a criterion, a pick is worth 1 to the side it chose, 0 to the other, half to each on a tie;
//  2. several answers to one case are not several witnesses: a case counts once, as the mean of its pairs;
//  3. a criterion's win rate is the mean over the cases, with a t interval: mean ± t × spread between the cases ÷ √cases;
//  4. better or worse on it only when even (a half) lies outside the interval;
//  5. grades explain and never decide: their differences are worked out the same way, case by case. Two equal replies are
//     a difference of nothing; a pair with an empty reply has no grade and is in none of them;
//  6. what says how a judge leans counts only the picks a judge gave;
//  7. a guardrail holds the version: paired by case, it is breached when its cases go down clearly more often than up
//     (a two-sided sign test at 5 %). A guardrail nothing could be read for is not checked, never passed.
import type {
	Bar,
	CheckStep,
	ComparisonNumbers,
	Count,
	CriterionEvidence,
	CriterionPick,
	Finding,
	GradeStep,
	GuardrailWord,
	Interval,
	Side,
	Threshold,
	Trust,
} from "@graph-bench/contracts";

/** One pair as it was judged. */
export interface JudgedPair {
	case: string;
	/** Which side the judge was shown first. */
	first: Side;
	/** A pick for the whole pair from no judge of criteria: two equal replies, an empty one, a pick of before or of an
	 * import. Each criterion reads it last, after its own pick and its grades. */
	better?: Side | "tie";
	/** By criterion, the pairwise judge's pick (criterion-verdicts#D2); absent in files of before, read from the grades. */
	picks?: Record<string, CriterionPick>;
	/** By criterion, the picking judge's; absent for a pair no judge read. */
	grades?: Record<Side, Record<string, number>>;
	/** By criterion graded by a judge of its own, each reply alone; a side it did not grade has none. */
	singleGrades?: Record<Side, Record<string, number>>;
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

/** A judge, or the replies themselves, settled it: picks on its criteria, grades, or a pick of before. */
const isRead = (pair: JudgedPair): boolean =>
	pair.picks !== undefined ||
	pair.better !== undefined ||
	pair.grades !== undefined ||
	pair.singleGrades !== undefined;

/** Too many pairs without a pick to read the evidence plainly. */
export const lacksPicks = (all: readonly JudgedPair[]) =>
	all.filter((pair) => !isRead(pair)).length > all.length * NO_PICK_MOST;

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
	criteria: readonly {
		name: string;
		guardrail?: true;
		grader: "pairwise" | "single";
	}[],
	checks: readonly CheckStep[],
): GuardrailWord[] {
	const judged = criteria.flatMap(
		({ name, guardrail, grader }): GuardrailWord[] => {
			if (!guardrail) return [];
			const byCase = byCaseOf(pairs, ({ grades, isEqual }) =>
				isEqual
					? 0
					: grades && (grades.a[name] as number) - (grades.b[name] as number),
			);
			if (!byCase.length) return [{ name, grader, state: "not checked" }];
			const worse = worseOf(byCase);
			return [
				worse
					? { name, grader, state: "worse", worse }
					: { name, grader, state: "no worse" },
			];
		},
	);
	const scripted = checks.flatMap(
		({ name, guardrail, worse, a, b }): GuardrailWord[] =>
			!guardrail
				? []
				: !a.of || !b.of
					? [{ name, grader: "script", state: "not checked" }]
					: worse
						? [{ name, grader: "script", state: "worse", worse }]
						: [{ name, grader: "script", state: "no worse" }],
	);
	return [...judged, ...scripted];
}

/** Every pairwise pick of a pair, by criterion: what says how the judge leans (rule 6). */
const judgePicksOf = (pair: JudgedPair): CriterionPick[] =>
	Object.values(pair.picks ?? {});

/** What a finished comparison says; undefined when no pair was read. `isShort`: too many sends failed on one side. */
export function numbersOf(
	all: readonly JudgedPair[],
	options: {
		kind: "full" | "look" | "selfCheck" | "imported";
		criteria: readonly string[];
		/** The rubric's guardrails among its criteria. */
		guardrails?: readonly string[];
		/** Its criteria graded by a single grader, each reply alone. */
		single?: readonly string[];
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
		/** The criteria version `a` targets: they lead the evidence line. */
		targets?: readonly string[];
	},
): ComparisonNumbers | undefined {
	const pairs = all.filter(isRead);
	if (pairs.length === 0) return undefined;
	const cases = new Set(pairs.map((pair) => pair.case)).size;
	const identical = [...Map.groupBy(pairs, (pair) => pair.case)].filter(
		([, held]) => held.every((pair) => pair.isEqual),
	).length;
	const noPick = all.length - pairs.length;
	const perCase = new Set(
		[...Map.groupBy(pairs, (pair) => pair.case).values()].map(
			(held) => held.length,
		),
	);
	const caveat = options.isShort
		? "failed sends"
		: options.isCut
			? "samples left out"
			: lacksPicks(all)
				? "pairs without a pick"
				: undefined;
	const checks = (options.scripts ?? []).map((each) => {
		const step = checkStepOf(all, each);
		return each.threshold
			? { ...step, bar: barOf(each.threshold, step.a, step.b) }
			: step;
	});
	// a criterion's grades read its dedicated judge's where it has one, the picking judge's otherwise
	const byCriterion = pairs.map((pair) =>
		pair.singleGrades
			? {
					...pair,
					grades: {
						a: { ...pair.grades?.a, ...pair.singleGrades.a },
						b: { ...pair.grades?.b, ...pair.singleGrades.b },
					},
				}
			: pair,
	);
	const guardrails = guardrailsOf(
		byCriterion,
		options.criteria.map((name) => ({
			name,
			grader: options.single?.includes(name)
				? ("single" as const)
				: ("pairwise" as const),
			...(options.guardrails?.includes(name)
				? { guardrail: true as const }
				: {}),
		})),
		checks,
	);
	const evidence = criterionEvidence(
		pairs,
		{
			criteria: options.criteria.map((name) => ({
				name,
				...(options.guardrails?.includes(name)
					? { guardrail: true as const }
					: {}),
				grader: options.single?.includes(name)
					? ("single" as const)
					: ("pairwise" as const),
			})),
			checks: options.scripts ?? [],
		},
		options.trust,
	);
	const isLook = options.kind === "look";
	// how the judge leans: each pairwise pick on a criterion is one witness; a judge outside the bench gives a pair's pick alone
	const leansOn = pairs.flatMap((pair) =>
		(pair.picks
			? judgePicksOf(pair)
			: options.kind === "imported" && pair.better
				? [pair.better]
				: []
		).map((pick) => ({ pair, pick })),
	);
	const chosen = leansOn.filter(({ pick }) => pick !== "tie");
	const longer = countOf(
		chosen.flatMap(({ pair: { words }, pick }) =>
			words.a === words.b ? [] : [words.a > words.b === (pick === "a")],
		),
	);
	const alike = leansOn.filter(
		({ pair: { words } }) =>
			Math.min(words.a, words.b) >= ALIKE_LEAST * Math.max(words.a, words.b),
	);
	const second = countOf(chosen.map(({ pair, pick }) => pick !== pair.first));
	const orders = [
		...Map.groupBy(
			pairs.filter((pair) => pair.picks || pair.better),
			(pair) => pair.answers,
		).values(),
	];
	const sameOrder = (one: JudgedPair, other: JudgedPair): boolean[] =>
		one.picks && other.picks
			? Object.entries(one.picks).map(
					([name, pick]) => other.picks?.[name] === pick,
				)
			: [one.better === other.better];
	const consistency =
		options.kind === "selfCheck" || options.kind === "imported"
			? countOf(
					orders.flatMap(([one, other]) =>
						one && other ? sameOrder(one, other) : [],
					),
				)
			: undefined;
	const equal = pairs.filter((pair) => pair.isEqual).length;
	const twice = pairs.filter((pair) => pair.twice).length;
	return {
		evidence,
		evidenceLine: evidenceLine(evidence, options.targets),
		...(caveat ? { caveat } : {}),
		cases,
		...(identical && options.kind === "selfCheck"
			? { identicalCases: identical }
			: {}),
		...(perCase.size === 1 && !noPick
			? { answersEach: pairs.length / cases }
			: {}),
		pairs: { noPick },
		...(equal ? { equal } : {}),
		criteria: byCriterion.some((pair) => pair.grades)
			? options.criteria.map((name) => ({
					name,
					...(options.guardrails?.includes(name)
						? { guardrail: true as const }
						: {}),
					grader: options.single?.includes(name)
						? ("single" as const)
						: ("pairwise" as const),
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
					alike: {
						share: mean(alike.map(({ pick }) => PICK_WORTH[pick])),
						pairs: new Set(alike.map(({ pair }) => pair)).size,
					},
				}
			: {}),
		...(twice ? { pickedTwice: twice } : {}),
		...(second ? { second } : {}),
		...(consistency ? { consistency } : {}),
	};
}

/**
 * Where a comparison leaves version `a` on the criteria it targets (criterion-verdicts#D3, the gate's own word, never
 * shown): `better` when every target is clearly better and no guardrail breached; `worse` when a target is clearly worse
 * or a guardrail breached; `not certain` otherwise, and always without targets: never guessed.
 */
export function standingOnTargets(
	evidence: readonly CriterionEvidence[],
	targets: readonly string[],
): "better" | "worse" | "not certain" {
	const targeted = evidence.filter((each) => targets.includes(each.criterion));
	if (evidence.some((each) => each.guardrail === "breached")) return "worse";
	if (targeted.some((each) => standingOf(each) === "worse")) return "worse";
	return targeted.length &&
		targeted.every((each) => standingOf(each) === "better")
		? "better"
		: "not certain";
}

/** The gate's word for a finished comparison, kept on its record: a look only leans (criterion-verdicts#D3, A). */
export function foundOnTargets(
	kind: "full" | "look" | "selfCheck" | "imported",
	{ evidence }: Pick<ComparisonNumbers, "evidence">,
	targets: readonly string[],
): Finding {
	const standing = standingOnTargets(evidence, targets);
	if (kind !== "look") return standing;
	return standing === "better"
		? "leans better"
		: standing === "worse"
			? "leans worse"
			: "leans neither way";
}

/** A criterion as the evidence reads it: its grader, and whether it is a guardrail. */
interface EvidenceCriterion {
	name: string;
	guardrail?: true;
	grader?: "pairwise" | "single";
}

/** `a`'s pick on a criterion of one pair: the pairwise judge's, else by comparing the grades it has (old files, single graders). */
function pickOn(
	pair: JudgedPair,
	{ name, grader }: EvidenceCriterion,
): CriterionPick | undefined {
	if (pair.isEqual) return "tie";
	const isSingle = grader === "single";
	const picked = isSingle ? undefined : pair.picks?.[name];
	if (picked) return picked;
	const grades = isSingle
		? pair.singleGrades
		: (pair.grades ?? pair.singleGrades);
	const a = grades?.a[name];
	const b = grades?.b[name];
	if (a === undefined || b === undefined) return pair.better;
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
				criterion.grader === "single" ? "single" : "pairwise",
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
 * The evidence in one line, the targets first, never an overall pick (criterion-verdicts#D3):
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
		// a guardrail is said held or breached only, never won (v1-F29)
		const held = ordered.filter(
			(each) => !each.guardrail && standingOf(each) === standing,
		);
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
