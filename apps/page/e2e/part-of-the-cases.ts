// What the instance answers of a shop's experiment whose versions are tried on part of its cases, at each moment of the
// drawing (runs-cases-waves#D37): v1 on two picked cases, one judged, both, then six more; then v2 tried too, then v3; and the
// results the drawing doesn't show. Every count comes from the same replays.
import type {
	CaseStand,
	CaseSummary,
	ComparisonDetail,
	CriterionVerdict,
	NowDoing,
	OverviewExperiment,
	OverviewVersion,
	PairRow,
	RubricCriterion,
	StageTimes,
	SumLine,
	UntriedCase,
	WaveCase,
	Way,
} from "@graph-bench/contracts";
import {
	detail,
	type ExperimentsWhole,
	experiment,
	versionNamed,
} from "../src/experiment/experiment.fixture";

const AT = "2026-12-24T18:00:00.000Z";
const minute = (nth: number) =>
	new Date(Date.parse(AT) + nth * 60_000).toISOString();
const secondsAgo = (count: number) =>
	new Date(Date.now() - count * 1000).toISOString();
const REPLAYS = 3;

const QUESTIONS: RubricCriterion[] = [
	{
		name: "says the date",
		asks: "Which reply says when the order arrives?",
		grader: "pairwise",
		nodes: ["write"],
	},
	{
		name: "stays polite",
		asks: "Is the reply polite?",
		grader: "yes or no",
		nodes: ["write"],
		guardrail: true,
	},
	{
		name: "invents nothing",
		asks: "Is every fact of the reply in the order?",
		grader: "yes or no",
		nodes: ["write"],
		guardrail: true,
	},
	{
		name: "under 80 words",
		asks: "words 0-80",
		check: "words 0-80",
		grader: "programmatic",
		nodes: ["write"],
		guardrail: true,
	},
];
const [GOAL = "", ...GUARDS] = QUESTIONS.map(({ name }) => name);

const OPENS = [
	"Where is my order?",
	"I was charged twice, once on Monday and once today",
	"Can I still change the address?",
	"The parcel came open",
	"Do you ship to Norway?",
	"I want my money back",
	"Wrong size, what now?",
	"Is it in stock in blue?",
	"My code doesn't work",
	"Gift wrap, please",
	"Nobody was home",
	"Cancel my order",
];

/** How a case's replays went, by the case's own difference. */
const WENT: Record<string, readonly Way[]> = {
	better: ["better", "better", "better"],
	mostly: ["better", "same", "better"],
	somewhat: ["same", "better", "same"],
	level: ["same", "same", "same"],
	slightly: ["same", "worse", "same"],
	worse: ["worse", "worse", "same"],
};
const SHARE: Record<Way, number> = { better: 1, same: 0.5, worse: 0 };

interface Tried {
	/** How each case went, by its place, in the order they were run. */
	went: readonly (readonly [at: number, how: keyof typeof WENT])[];
	standing: CriterionVerdict["standing"];
	/** By place, those of the wave at work: so many of their replays in, or judged; those judged are in `went` too. */
	round?: { cases: readonly number[]; done: number; isWithJudges?: true };
	/** With the judges, no case answered on every criterion: how the cases went on each, by its place, of so many replays. */
	apart?: { went: readonly Tried["went"][]; replays: number };
	/** Replayed, and with no judge yet. */
	unjudged?: readonly number[];
	/** Judged against another version than the original. */
	against?: string;
}

interface Moment {
	question: string;
	cases: number;
	v1: Tried;
	v2?: Tried;
	v3?: Tried;
	/** The list's names and what each should show; those past `cases` have no run yet. */
	named?: readonly (readonly [name: string, shows: string])[];
	/** Judged, and their lines taken out of the file since. */
	takenOut?: string[];
	/** What a case of it took. */
	perCase?: OverviewVersion["perCase"];
}

const caseNamed = (at: number) => `r${at * 3 + 4}`;
const opensOf = (at: number) => OPENS[at % OPENS.length] ?? "";
const PICKED = [0, 1];
/** An answer with the list's own names in it, where the moment has some. */
const inItsNames = <Answer>(answer: Answer, { named = [] }: Moment): Answer =>
	named.reduce(
		(its, [name], at) =>
			JSON.parse(
				JSON.stringify(its).replaceAll(`"${caseNamed(at)}"`, `"${name}"`),
			),
		answer,
	);

const standsOf = (cases: number, tried: Tried): CaseStand[] =>
	Array.from({ length: cases }, (_, at) =>
		tried.went.some(([place]) => place === at)
			? "judged"
			: tried.round?.cases.includes(at)
				? tried.round.isWithJudges
					? "replayed"
					: "in this wave"
				: tried.unjudged?.includes(at)
					? "replayed"
					: "not tried",
	);

const intervalOf = (deltas: readonly number[]) => {
	const n = deltas.length;
	if (n === 1) return { value: ((deltas[0] ?? 0) + 1) / 2, low: 0, high: 1 };
	const mean = deltas.reduce((sum, each) => sum + each, 0) / n;
	const spread = Math.sqrt(
		deltas.reduce((sum, each) => sum + (each - mean) ** 2, 0) / (n - 1),
	);
	const half = ((n < 3 ? 12.7 : 2.365) * spread) / Math.sqrt(n);
	const share = (value: number) => Math.max(0, Math.min(1, (value + 1) / 2));
	return {
		value: share(mean),
		low: share(mean - half),
		high: share(mean + half),
	};
};

const deltaOf = (how: keyof typeof WENT) =>
	(WENT[how] ?? []).reduce((sum, way) => sum + 2 * SHARE[way] - 1, 0) / REPLAYS;

/** Any answer in: it has a comparison to show. */
const isAnswered = ({ went, apart }: Tried) => went.length > 0 || !!apart;

function verdictsOf(tried: Tried): CriterionVerdict[] {
	const { went, standing, apart } = tried;
	if (apart)
		return QUESTIONS.flatMap((_, at): CriterionVerdict[] => {
			const its = apart.went[at] ?? [];
			const [verdict] = verdictsOf({ went: its, standing }).slice(at);
			if (!verdict) return [];
			return its.length * REPLAYS < apart.replays
				? [{ ...verdict, replaysAsked: apart.replays }]
				: [verdict];
		});
	const ways = went.flatMap(([, how]) => WENT[how] ?? []);
	const count = (way: Way) => ways.filter((each) => each === way).length;
	const deltas = went.map(([, how]) => deltaOf(how));
	const n = went.length;
	const isAny = n > 0;
	const on = {
		nodes: ["write"],
		n,
		cases: n,
		deltas: went.map(([at, how]) => ({
			case: caseNamed(at),
			delta: deltaOf(how),
		})),
		answered: { count: n * REPLAYS * 2, of: n * REPLAYS * 2 },
	};
	const few = n < 6;
	return [
		{
			...on,
			reading: GOAL,
			grader: "pairwise",
			standing: isAny ? standing : "not judged yet",
			moved: {
				up: deltas.filter((each) => each > 0).length,
				down: deltas.filter((each) => each < 0).length,
			},
			spread: { low: 0.36, high: 0.64 },
			...(isAny
				? {
						winRate: intervalOf(deltas),
						went: {
							better: count("better"),
							same: count("same"),
							worse: count("worse"),
						},
					}
				: {}),
		},
		...QUESTIONS.slice(1).map(
			({ name, grader }): CriterionVerdict => ({
				...on,
				reading: name,
				grader,
				guardrail: true,
				standing: !isAny ? "not judged yet" : "no clear difference",
				moved: { up: 0, down: 0 },
				spread: { low: -0.14, high: 0.14 },
				...(isAny
					? {
							difference: {
								value: 0,
								low: few ? -1 : -0.12,
								high: few ? 1 : 0.12,
							},
							went: { better: 0, same: n * REPLAYS, worse: 0 },
						}
					: {}),
			}),
		),
	];
}

const sumOf = (replays: number): SumLine[] => {
	const again = Math.floor(replays / 4);
	const all = replays * 3 * 2 - again;
	const carried = replays > 6 ? 36 : 0;
	return [
		{ says: "replays judged", count: replays },
		{ says: "criteria a judge answers", count: 3, by: "times" },
		{ says: "each better, worse or same takes 2", count: 2, by: "times" },
		...(again
			? [
					{
						says: "same output twice, judged once",
						count: again,
						by: "less" as const,
					},
				]
			: []),
		{ says: "judgments", count: all, by: "is" },
		...(carried
			? [{ says: "carried over", count: carried, by: "part" as const }]
			: []),
		{
			says: `new, by ${carried ? 9 : 6} judges`,
			count: all - carried,
			by: "part",
		},
	];
};

const timed = (
	at: StageTimes["at"],
	name: string,
	of: number,
	from: number,
): StageTimes => ({
	at,
	name,
	done: of,
	of,
	startedAt: minute(from),
	endedAt: minute(from + 2),
});

function versionOf(
	name: string,
	why: string,
	{ cases, named, perCase, takenOut }: Moment,
	tried: Tried,
	result: number,
): OverviewVersion {
	const { went, round, unjudged = [] } = tried;
	const judged =
		went.filter(([at]) => !round?.cases.includes(at)).length * REPLAYS;
	const coming = (round?.cases.length ?? 0) * REPLAYS;
	const waves: WaveCase[][] = [
		went.map(([at]) => at).filter((at) => !round?.cases.includes(at)),
		[...(round?.cases ?? []), ...unjudged],
	].flatMap((its) =>
		its.length
			? [its.map((at) => ({ case: caseNamed(at), from: 0, to: REPLAYS }))]
			: [],
	);
	const progress = round && {
		doing: round.isWithJudges ? ("judging" as const) : ("replaying" as const),
		done: round.done,
		of: coming,
		startedAt: secondsAgo(22),
	};
	const beside = timed(
		1,
		`${tried.against ?? "original"} replays`,
		(tried.against ? went.length : cases) * REPLAYS,
		0,
	);
	return versionNamed(name, {
		why,
		...(isAnswered(tried) ? { result } : { unjudged: true as const }),
		stands: standsOf(named?.length ?? cases, tried),
		...(tried.against ? { against: tried.against } : {}),
		waves,
		...(perCase ? { perCase } : {}),
		...(takenOut ? { judgedTakenOut: takenOut } : {}),
		...(round ? { inRound: round.cases.map(caseNamed) } : {}),
		...(progress ? { progress } : {}),
		stage: round?.isWithJudges
			? {
					at: 3,
					words: `judging ${name}`,
					done: judged + round.done,
					of: judged + coming,
					// a replay's answers in both orders on each criterion a judge reads: the code's own check asks none
					...(tried.apart
						? {
								judgments: {
									done:
										tried.apart.went.slice(0, 3).flat().length * REPLAYS * 2,
									of: coming * 3 * 2,
								},
							}
						: {}),
					unit: "replays judged",
					start: { startedAt: minute(-2), endedAt: minute(0) },
					times: [
						beside,
						timed(2, `${name} replays`, judged + coming, 3),
						{
							at: 3,
							name: "judging",
							done: judged + round.done,
							of: judged + coming,
							startedAt: secondsAgo(6),
						},
					],
				}
			: round
				? {
						at: 2,
						words: `replaying ${name}`,
						done: judged + round.done,
						of: judged + coming,
						unit: "replays",
						...(judged ? { judged: { done: judged, of: judged } } : {}),
						start: { startedAt: minute(-2), endedAt: minute(0) },
						times: [
							beside,
							{
								at: 2,
								name: `${name} replays`,
								done: judged + round.done,
								of: judged + coming,
								startedAt: secondsAgo(22),
								...(judged
									? {
											waves: [
												{ done: judged, of: judged },
												{ done: round.done, of: coming },
											],
										}
									: {}),
							},
						],
					}
				: {
						at: 3,
						words: `${name} judged`,
						done: judged,
						of: judged,
						unit: "replays judged",
						start: { startedAt: minute(-2), endedAt: minute(0) },
						times: [
							beside,
							timed(
								2,
								`${name} replays`,
								judged + unjudged.length * REPLAYS,
								3,
							),
							{ ...timed(3, "judging", judged, 6), sum: sumOf(judged) },
						],
					},
	});
}

const recordedAt = (at: number) => ({
	opens: opensOf(at),
	said: "Order 1204, it said two days.",
	turn: 2,
	turns: 3,
	at: "2026-12-24T09:12:00.000Z",
});

function detailOf(
	{ cases, takenOut }: Moment,
	n: number,
	name: string,
	why: string,
	tried: Tried,
): ComparisonDetail {
	const { went, round, unjudged = [] } = tried;
	const run = [
		...went.map(([at, how]) => ({ at, how })),
		...[...(round?.cases ?? []), ...unjudged]
			.filter((at) => !went.some(([place]) => place === at))
			.map((at) => ({ at, how: undefined })),
	];
	const pairs = run.flatMap(({ at, how }, place) =>
		Array.from({ length: REPLAYS }, (_, replay): PairRow => {
			const nth = place * REPLAYS + replay;
			const way = how && WENT[how]?.[replay];
			const toReplay =
				!how &&
				round !== undefined &&
				!round.isWithJudges &&
				nth - went.length * REPLAYS >= round.done;
			return {
				id: `p${nth + 1}`,
				case: caseNamed(at),
				...(toReplay ? { toReplay: true as const } : {}),
				readings: QUESTIONS.map(({ name: reading, grader }) => ({
					reading,
					grader,
					...(!way
						? { pending: true as const }
						: grader === "pairwise"
							? { bShare: SHARE[way] }
							: { a: 1, b: 1 }),
				})),
			};
		}),
	);
	const summaries = run.map(({ at, how }): CaseSummary => {
		const delta = how ? deltaOf(how) : 0;
		return {
			case: caseNamed(at),
			conversation: `t${at}`,
			pairs: REPLAYS,
			deltas: how
				? [
						{ reading: GOAL, delta },
						...GUARDS.map((reading) => ({ reading, delta: 0 })),
					]
				: [],
			...(how
				? {
						goal: delta > 0 ? "better" : delta < 0 ? "worse" : "same",
					}
				: {}),
			spread: { value: 0 },
			unstable: false,
			recorded: recordedAt(at),
			...(PICKED.includes(at) ? { picked: true as const } : {}),
		};
	});
	const tries = new Set(run.map(({ at }) => at));
	const untried = Array.from({ length: cases }, (_, at) => at)
		.filter((at) => !tries.has(at))
		.map(
			(at): UntriedCase => ({
				case: caseNamed(at),
				recorded: recordedAt(at),
				original: "judged",
			}),
		);
	const held = {
		...detail.experiment,
		n,
		address: `exp:${n}`,
		rubric: { criteria: QUESTIONS, at: AT },
	};
	const { comparison, ...rest } = detail;
	return {
		...rest,
		a: tried.against ?? "original",
		b: name,
		experiment: held,
		versions: { b: { ...detail.versions.b, name, why } },
		pairs,
		cases: summaries,
		conversations: run.length,
		...(untried.length ? { untried } : {}),
		...(isAnswered(tried)
			? {
					comparison: {
						...comparison,
						n: n * 10 + Number(name.slice(1)),
						a: tried.against ?? "original",
						b: name,
						pairs: tried.apart?.replays ?? went.length * REPLAYS,
						verdicts: verdictsOf(tried),
						...(takenOut
							? { judgedTakenOut: takenOut, byChance: undefined }
							: {}),
					},
				}
			: {}),
	};
}

const FIRST: Tried["went"] = [
	[0, "better"],
	[1, "mostly"],
];
const EIGHT: Tried["went"] = [
	...FIRST,
	[2, "mostly"],
	[3, "somewhat"],
	[4, "mostly"],
	[5, "level"],
	[6, "slightly"],
	[7, "better"],
];
const GOAL_SAID = "Replies say when the order arrives";
const perCase = { ms: 9_000, dollars: 0.002 };
const first: Tried = { went: FIRST, standing: "no clear difference" };
const eight: Tried = { went: EIGHT, standing: "better" };
const CANT_TELL: Tried = {
	went: EIGHT.map(([at]) => [
		at,
		(["somewhat", "slightly", "level"] as const)[at % 3] ?? "level",
	]),
	standing: "no clear difference",
	against: "v1",
};
const NEXT = [2, 3, 4, 5, 6, 7];

export const MOMENTS: Record<string, Moment> = {
	start: {
		question: GOAL_SAID,
		cases: 12,
		v1: {
			went: [],
			standing: "not judged yet",
			round: { cases: [0, 1], done: 3 },
		},
	},
	one: {
		question: GOAL_SAID,
		cases: 12,
		v1: {
			went: [[0, "better"]],
			standing: "no clear difference",
			round: { cases: [0, 1], done: 3, isWithJudges: true },
		},
	},
	first: { question: GOAL_SAID, cases: 12, v1: first, perCase },
	more: {
		question: GOAL_SAID,
		cases: 12,
		v1: { ...first, round: { cases: NEXT, done: 7 } },
		perCase,
	},
	eight: { question: GOAL_SAID, cases: 12, v1: eight, perCase },
	two: {
		question: GOAL_SAID,
		cases: 12,
		v1: eight,
		v2: {
			went: [
				[3, "level"],
				[5, "somewhat"],
			],
			standing: "no clear difference",
		},
		perCase,
	},
	none: {
		question: GOAL_SAID,
		cases: 12,
		v1: eight,
		v2: CANT_TELL,
		perCase,
	},
	reading: {
		question: GOAL_SAID,
		cases: 12,
		v1: eight,
		v2: CANT_TELL,
		v3: {
			went: [],
			standing: "not judged yet",
			round: { cases: [0, 1], done: 1 },
		},
		perCase,
	},
	against: {
		question: "v2 judged against v1",
		cases: 12,
		v1: eight,
		v2: {
			went: EIGHT.map(([at]) => [at, at % 4 ? "worse" : "level"]),
			standing: "worse",
			against: "v1",
		},
		perCase,
	},
	"no-gain": {
		question: "No clear gain from eight cases",
		cases: 16,
		v1: {
			went: EIGHT.map(([at]) => [
				at,
				(["somewhat", "slightly", "level"] as const)[at % 3] ?? "level",
			]),
			standing: "no clear difference",
		},
		perCase,
	},
	worse: {
		question: "Worse on eight cases",
		cases: 16,
		v1: {
			went: EIGHT.map(([at]) => [at, at % 4 ? "worse" : "level"]),
			standing: "worse",
		},
	},
	"not-judged": {
		question: "Replayed and not judged yet",
		cases: 16,
		v1: { ...eight, unjudged: [8, 9, 10] },
		perCase,
	},
	apart: {
		question: "One criterion is answered before another",
		cases: 12,
		v1: {
			went: [],
			standing: "no clear difference",
			round: { cases: [0, 1], done: 0, isWithJudges: true },
			apart: { went: [[[0, "better"]], FIRST, [], FIRST], replays: 6 },
		},
	},
	all: {
		question: "Judged on every case",
		cases: 12,
		v1: {
			went: Array.from({ length: 12 }, (_, at) => [
				at,
				(["somewhat", "slightly", "level"] as const)[at % 3] ?? "level",
			]),
			standing: "no clear difference",
		},
		perCase,
	},
	named: {
		question: "Two cases of the list have no run yet",
		cases: 5,
		named: [
			["late-order", "when an order on its way arrives"],
			["charged-twice", "two charges for one order, on two days"],
			["new-address", "a change of address once the order left"],
			["open-parcel", "a parcel that came open, with nothing missing"],
			["norway", "a country the shop does not ship to"],
			["refund-refused", "a refund the rules forbid"],
			["long-document", "40 pages, two languages"],
		],
		v1: first,
		perCase,
	},
	"taken-out": {
		question: "Two judged cases taken out of the list",
		cases: 6,
		v1: {
			went: Array.from({ length: 6 }, (_, at) => [
				at,
				at % 3 ? "better" : "mostly",
			]),
			standing: "better",
		},
		takenOut: ["third-late-parcel", "gift-wrap"],
		perCase,
	},
	sixty: {
		question: "Sixty cases",
		cases: 60,
		v1: {
			went: Array.from({ length: 23 }, (_, at) => [
				at,
				(["better", "mostly", "somewhat", "level", "slightly"] as const)[
					at % 5
				] ?? "level",
			]),
			standing: "better",
		},
		perCase,
	},
};

const WHY = {
	v1: "The reply opens with the delivery date",
	v2: "The reply names the carrier",
	v3: "The reply says what to do if it is late",
};

/** The experiment's number at each moment. */
export const numberOf = (moment: string): number =>
	Object.keys(MOMENTS).indexOf(moment) + 1;

/** What goes on on the version at work: three replays out, the rest of its wave after them. */
function nowOf(
	name: string,
	progress: NonNullable<OverviewVersion["progress"]>,
	{ cases, done, isWithJudges }: NonNullable<Tried["round"]>,
): NowDoing {
	const replays = cases
		.flatMap((at) =>
			Array.from({ length: REPLAYS }, (_, replay) => ({
				on: name,
				case: caseNamed(at),
				replay: replay + 1,
			})),
		)
		.slice(done)
		.map((each, at) => ({
			...each,
			is: isWithJudges
				? ("to judge" as const)
				: at < 3
					? ("running" as const)
					: ("next" as const),
		}));
	return {
		what: isWithJudges ? "judging" : "replaying",
		on: name,
		since: progress.startedAt ?? "",
		done: progress.done,
		of: progress.of,
		replays: isWithJudges ? replays : replays.slice(0, 4),
	};
}

const experimentOf = (key: string, moment: Moment): OverviewExperiment => {
	const { question, cases, v1, v2, v3, named } = moment;
	const n = numberOf(key);
	const versions = [
		versionNamed("original", {
			stands: [
				...Array<CaseStand>(cases).fill("judged"),
				...Array<CaseStand>(Math.max(0, (named?.length ?? 0) - cases)).fill(
					"not tried",
				),
			],
			itself: [
				{
					reading: GOAL,
					grader: "pairwise",
					standing: "not judged yet",
					spread: { low: 0.36, high: 0.64 },
				},
				...QUESTIONS.slice(1).map(({ name, grader }) => ({
					reading: name,
					grader,
					guardrail: true as const,
					standing: "not judged yet" as const,
					spread: { low: -0.14, high: 0.14 },
				})),
			],
		}),
		versionOf("v1", WHY.v1, moment, v1, n * 10 + 1),
		...(v2 ? [versionOf("v2", WHY.v2, moment, v2, n * 10 + 2)] : []),
		...(v3 ? [versionOf("v3", WHY.v3, moment, v3, n * 10 + 3)] : []),
	];
	const round = v3?.round ?? v2?.round ?? v1.round;
	const atWork = versions.find((each) => each.progress);
	const { best: _, ...held } = experiment;
	return {
		...held,
		n,
		question,
		at: AT,
		step: "support",
		cases,
		recorded: cases,
		spent: 0.05,
		questions: QUESTIONS,
		everyCase: named
			? named.map(([name, shows], at) => ({
					case: name,
					shows,
					...(at < cases
						? { run: `support/r${at + 1}`, opens: opensOf(at) }
						: {}),
				}))
			: Array.from({ length: cases }, (_, at) => ({
					case: caseNamed(at),
					run: `support/r${at + 1}`,
					opens: opensOf(at),
				})),
		versions,
		...(round && atWork?.progress && atWork.stage
			? {
					now: nowOf(atWork.name, atWork.progress, round),
					stage: atWork.stage,
				}
			: {}),
		comparisons: (["v2", "v1"] as const).flatMap((name, at) => {
			const its = name === "v1" ? v1 : v2;
			return its && isAnswered(its)
				? [
						{
							n: n * 10 + Number(name.slice(1)),
							at: AT,
							startedAt: minute(0),
							judgedAt: minute(8 - at),
							a: its.against ?? "original",
							b: name,
							verdicts: verdictsOf(its),
						},
					]
				: [];
		}),
	};
};

const overview: ExperimentsWhole = {
	experiments: Object.entries(MOMENTS).map(([key, moment]) =>
		inItsNames(experimentOf(key, moment), moment),
	),
	setups: [],
};

/** What an experiments path answers; none for any other. */
export function partAnswerOf(path: string): unknown {
	if (path === "/api/experiments-listed") return overview;
	for (const [key, moment] of Object.entries(MOMENTS)) {
		const n = numberOf(key);
		for (const name of ["v1", "v2", "v3"] as const) {
			const tried = moment[name];
			if (
				tried &&
				(path === `/api/comparisons/${n * 10 + Number(name.slice(1))}` ||
					path === `/api/experiments/${n}/versions/${name}`)
			)
				return inItsNames(detailOf(moment, n, name, WHY[name], tried), moment);
		}
	}
	return undefined;
}
