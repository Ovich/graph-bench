// What the instance answers of its experiments, each at another moment: nothing recorded; cases played, the original run on
// two; the original with its judges; judged, the first version to come; three conversations judged, one more picked; eight judged, one more picked, the original against
// itself, a version still replayed. Every count comes from the same replays.
import type {
	ComparisonDetail,
	CriterionVerdict,
	OverviewExperiment,
	OverviewVersion,
	PairDetail,
	PairReadingSummary,
	PairRow,
	SampleView,
	StageTimes,
} from "@graph-bench/contracts";
import {
	beforeAnyVersion,
	detail,
	type ExperimentsWhole,
	experiment,
	length,
	setupAt,
	tone,
	versionNamed,
} from "../src/experiment/experiment.fixture";

const AT = "2026-12-23T18:40:00.000Z";
const REPLAYS = 3;
const SAID = [
	"I ran the night shift for two years and now I want days",
	"Can you help me with my application?",
	"I left my last job in June, what do I say?",
	"I have no diploma but eleven years on the floor",
];

const WHO = ["Nurse to clinic lead", "", "Cook to kitchen lead", ""];
/** So many minutes into the hour before they were read. */
const minute = (nth: number) =>
	new Date(Date.parse(AT) - (60 - nth) * 60_000).toISOString();

type Recorded = NonNullable<ComparisonDetail["cases"][number]["recorded"]>;

/** Where the case of this place was recorded. */
const recordedAt = (of: number): Recorded => {
	const nth = of % SAID.length;
	return {
		...(WHO[nth] ? { title: WHO[nth] } : {}),
		opens: SAID[nth] ?? "",
		said: `From ${of + 2} February, I have a month to serve and the clinic must find someone first.`,
		turn: 7,
		turns: 11,
		at: "2026-12-22T09:12:00.000Z",
	};
};

type Stage = NonNullable<OverviewVersion["stage"]>;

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
	endedAt: minute(from + 5),
});

const judgedStage = (
	version: string,
	replays: number,
	judged: number,
): Stage => ({
	at: 3,
	words: `${version} judged`,
	done: judged,
	of: judged,
	unit: "replays judged",
	start: { startedAt: minute(-2), endedAt: minute(0) },
	times: [
		timed(1, "original replays", replays, 0),
		timed(2, `${version} replays`, replays, 6),
		timed(3, "judging", judged, 12),
	],
});

const originalStage: Stage = {
	at: 3,
	words: "original judged",
	done: 40,
	of: 40,
	unit: "replays judged",
	times: [timed(1, "original replays", 27, 0), timed(3, "judging", 40, 6)],
};

/** Six conversations, then two more: judged against itself on each. */
const originalInWaves: Stage = {
	...originalStage,
	times: [
		{
			...timed(1, "original replays", 24, 0),
			waves: [
				{ done: 18, of: 18 },
				{ done: 6, of: 6 },
			],
		},
		{
			...timed(3, "judging", 24, 6),
			waves: [
				{ done: 18, of: 18 },
				{ done: 6, of: 6 },
			],
		},
	],
};

const reusedReplays = (of: number): StageTimes => ({
	at: 1,
	name: "original replays",
	done: of,
	of,
	reusedFrom: minute(0),
});

const underWay = {
	doing: "replaying",
	done: 12,
	of: 27,
	startedAt: minute(40),
} as const;

/** The replays of so many cases, the last picked: most read better, every seventh the same, every ninth worse. */
function judged(count: number, isPicked: boolean) {
	const names = Array.from({ length: count }, (_, at) => `run-0${at + 41}`);
	const shareOf = (at: number) => (at % 9 === 8 ? 0 : at % 7 === 6 ? 0.5 : 1);
	const pairs: PairRow[] = names.flatMap((name, of) =>
		Array.from({ length: REPLAYS }, (_, replay) => {
			const at = of * REPLAYS + replay;
			return {
				id: `p${at + 1}`,
				case: name,
				readings: [
					{ reading: "tone", grader: "pairwise", bShare: shareOf(at) },
					{
						reading: "length",
						grader: "programmatic",
						a: 1,
						b: at % 5 ? 1 : 0,
					},
				],
			};
		}),
	);
	const meanOf = (name: string) =>
		pairs
			.filter((each) => each.case === name)
			.reduce((sum, { readings }) => sum + (readings[0]?.bShare ?? 0), 0) /
		REPLAYS;
	const cases: ComparisonDetail["cases"] = names.map((name, at) => ({
		case: name,
		conversation: `t${at + 1}`,
		pairs: REPLAYS,
		deltas: [
			{ reading: "tone", delta: 2 * meanOf(name) - 1 },
			{ reading: "length", delta: -0.33 },
		],
		spread: { value: 0 },
		unstable: false,
		recorded: recordedAt(at),
		...(isPicked && at === count - 1 ? { picked: true as const } : {}),
	}));
	const went = (is: (change: number) => boolean) =>
		pairs.filter(({ readings }) => is((readings[0]?.bShare ?? 0) - 0.5)).length;
	return {
		pairs,
		cases,
		conversations: count,
		went: {
			better: went((change) => change > 0),
			same: went((change) => change === 0),
			worse: went((change) => change < 0),
		},
	};
}

/** What a wave of the original added: these cases, every replay. */
const ownWave = (from: number, to: number) =>
	many.cases
		.slice(from, to)
		.map((each) => ({ case: each.case, from: 0, to: REPLAYS }));

const deltas = [{ case: "run-041", delta: 1 }];
const few = judged(4, true);
const many = judged(9, true);
const fewVerdicts: CriterionVerdict[] = [
	{
		...tone,
		deltas,
		n: few.conversations,
		standing: "no clear difference",
		cases: few.conversations,
		went: few.went,
	},
	{
		...length,
		deltas,
		guardrail: true,
		standing: "no clear difference",
		went: { better: 0, same: 9, worse: 3 },
	},
];
const manyVerdicts: CriterionVerdict[] = [
	{ ...tone, deltas, went: many.went, spread: { low: 0.41, high: 0.58 } },
	{
		...length,
		deltas,
		went: { better: 0, same: 21, worse: 6 },
		spread: { low: -0.12, high: 0.12 },
	},
];
const itself: CriterionVerdict[] = [
	{ ...tone, deltas, spread: { low: 0.44, high: 0.56 } },
	{ ...length, deltas, spread: { low: -0.1, high: 0.1 } },
];

const underSix: OverviewExperiment = {
	...experiment,
	n: 2,
	question: "The reply asks one thing at a time",
	at: AT,
	best: undefined,
	cases: 4,
	recorded: 10,
	versions: [
		versionNamed("original", { stage: originalStage }),
		versionNamed("v1", {
			why: "asks for the start date first",
			result: 21,
			stage: judgedStage("v1", 12, 12),
		}),
		versionNamed("v2", {
			why: "asks for the start date alone",
			unjudged: true,
			stopped: {
				kind: "failed",
				words: "stopped · failed 3 in a row, TypeError",
				startedAt: minute(30),
				at: minute(34),
			},
			stage: {
				at: 2,
				words: "replaying v2 · 4 of 12 replays, stopped",
				done: 4,
				of: 12,
				unit: "replays",
				halt: {
					cause:
						"v2 stopped, 3 replays in a row failed: TypeError: day is not a string",
					who: "agent",
					at: minute(34),
				},
				times: [
					reusedReplays(12),
					{
						at: 2,
						name: "v2 replays",
						done: 4,
						of: 12,
						startedAt: minute(30),
					},
				],
			},
		}),
	],
	comparisons: [
		{
			n: 21,
			at: AT,
			startedAt: minute(0),
			judgedAt: minute(17),
			a: "original",
			b: "v1",
			verdicts: fewVerdicts,
		},
	],
};

const fromSix: OverviewExperiment = {
	...experiment,
	n: 1,
	question: "The reply says when they can start",
	at: AT,
	now: {
		what: "replaying",
		on: "v4",
		since: underWay.startedAt,
		done: underWay.done,
		of: underWay.of,
	},
	best: {
		version: "v3",
		decided: "confirmed",
		results: experiment.best?.results ?? [],
	},
	cases: 9,
	recorded: 10,
	versions: [
		versionNamed("original", {
			itself,
			stage: originalInWaves,
			waves: [ownWave(0, 6), ownWave(6, 8)],
		}),
		versionNamed("v1", {
			why: "says the day",
			result: 11,
			earlierQuestions: true,
			stage: judgedStage("v1", 27, 27),
		}),
		versionNamed("v2", {
			why: "says the day and what it depends on, the notice they must give with it",
			result: 12,
			against: "v1",
			stage: judgedStage("v2", 27, 27),
		}),
		versionNamed("v3", {
			why: "opens on the day",
			result: 13,
			decided: { kind: "confirmed", reason: "held on the rest" },
			confirmation: 14,
			stage: { ...judgedStage("v3", 1027, 1027), at: 5, words: "v3 confirmed" },
		}),
		versionNamed("v4", {
			why: "opens on the day, shorter",
			unjudged: true,
			progress: underWay,
			stage: {
				at: 2,
				done: 12,
				of: 27,
				unit: "replays",
				words: "replaying v4 · 12 of 27 replays",
				times: [
					reusedReplays(27),
					{
						at: 2,
						name: "v4 replays",
						done: 12,
						of: 27,
						startedAt: minute(40),
						left: { words: "about 3 min left", how: "15 replays to go" },
					},
				],
			},
		}),
	],
	comparisons: [
		{ n: 14, a: "original", b: "v3", isConfirming: true as const },
		{ n: 13, a: "original", b: "v3" },
		{ n: 12, a: "v1", b: "v2" },
		{ n: 11, a: "original", b: "v1" },
	].map((each) => ({
		...each,
		at: AT,
		startedAt: minute(0),
		judgedAt: minute(17),
		verdicts: manyVerdicts,
	})),
};

const nothingRecorded: OverviewExperiment = {
	...beforeAnyVersion,
	n: 8,
	question: "The follow-up names the job",
	recorded: 0,
	spent: 0,
};

const casesToRun: OverviewExperiment = {
	...nothingRecorded,
	n: 9,
	question: "The reply thanks them once",
	everyCase: [
		{ case: "refund-refused", shows: "a refund the rules forbid" },
		{ case: "long-document", shows: "40 pages, two languages" },
	],
};

const originalJudging: OverviewExperiment = {
	...beforeAnyVersion,
	n: 10,
	cases: 8,
	recorded: 8,
	questions: experiment.questions,
	now: { what: "judging", on: "original", since: minute(40), done: 9, of: 24 },
	versions: [
		versionNamed("original", {
			progress: { doing: "judging", done: 9, of: 24, startedAt: minute(40) },
			stage: {
				at: 3,
				words: "judging original · 9 of 24 replays judged",
				done: 9,
				of: 24,
				unit: "replays judged",
				start: { startedAt: minute(-2), endedAt: minute(0) },
				times: [
					timed(1, "original replays", 24, 0),
					{
						at: 3,
						name: "judging",
						done: 9,
						of: 24,
						startedAt: minute(40),
						left: { words: "about 2 min left", how: "15 replays to go" },
					},
				],
			},
		}),
	],
};

const { now: _, ...judgingOver } = originalJudging;
const originalJudged: OverviewExperiment = {
	...judgingOver,
	n: 11,
	versions: [versionNamed("original", { itself, stage: originalStage })],
	nextToCome: "v1",
};

export const overview: ExperimentsWhole = {
	experiments: [
		originalJudged,
		originalJudging,
		casesToRun,
		nothingRecorded,
		beforeAnyVersion,
		underSix,
		fromSix,
	],
	setups: [setupAt(2)],
};

const comparedAs = (
	n: number,
	of: OverviewExperiment,
	{ went: _, ...held }: ReturnType<typeof judged>,
	verdicts: CriterionVerdict[],
): ComparisonDetail => {
	const { a = "original", b = "" } =
		of.comparisons.find((each) => each.n === n) ?? {};
	const version = of.versions.find(({ name }) => name === b);
	return {
		...detail,
		...held,
		a,
		b,
		versions: {
			b: { ...detail.versions.b, name: b, why: version?.why ?? "" },
		},
		comparison: {
			...detail.comparison,
			n,
			a,
			b,
			verdicts,
			files: [
				{
					path: "",
					answers: "",
					reading: "tone",
					items: 264,
					answered: 264,
				},
			],
		},
	};
};

/** A version not judged: so many of its replays are in. */
const replaysOf = (
	{ versions }: OverviewExperiment,
	name: string,
	{ pairs, cases, conversations }: ReturnType<typeof judged>,
	done: number,
): ComparisonDetail => {
	const { comparison: _, ...rest } = detail;
	const why = versions.find((each) => each.name === name)?.why ?? "";
	return {
		...rest,
		a: "original",
		b: name,
		versions: { b: { ...detail.versions.b, name, why } },
		conversations,
		cases: cases.map((each) => ({ ...each, deltas: [] })),
		pairs: pairs.map(({ readings, ...row }, nth) => ({
			...row,
			readings: readings.map(({ reading, grader }) => ({
				reading,
				grader,
				pending: true as const,
			})),
			...(nth < done ? {} : { toReplay: true as const }),
		})),
	};
};

/** What a replay left over has of its answers: its own, none side by side. */
const alone = ({
	reading,
	grader,
	a,
	pending,
}: PairReadingSummary): PairReadingSummary => ({
	reading,
	grader,
	...(grader === "pairwise" ? {} : { a, ...(pending ? { pending } : {}) }),
});

/** The original by itself, its replays of a case two and two as its judges have them, the one left over after them: its
 * answers in, still to come, or none asked while it has no question. */
const original = (
	count: number,
	{ asked, verdicts, waiting = [], played = 0 }: OriginalAt = {},
): ComparisonDetail => {
	const { pairs, cases, conversations } = judged(count + played, false);
	const { comparison, ...rest } = detail;
	const rubric = { ...rest.experiment.rubric, criteria: [] };
	const readingsOf = ({ readings }: PairRow): PairRow["readings"] =>
		asked === "judged"
			? readings
			: asked === "judging"
				? readings.map(({ reading, grader }) => ({
						reading,
						grader,
						pending: true as const,
					}))
				: [];
	return {
		...rest,
		...(asked ? {} : { experiment: { ...rest.experiment, rubric } }),
		a: "original",
		b: "original",
		versions: {},
		conversations,
		cases: cases.map((each) => ({
			...each,
			deltas: asked === "judged" ? each.deltas : [],
		})),
		pairs: pairs.slice(0, count * REPLAYS).flatMap((row, at): PairRow[] => {
			const nth = at % REPLAYS;
			if (nth === 1) return [];
			return [
				{
					id: row.id,
					case: row.case,
					replays: nth ? [3] : [1, 2],
					readings: nth ? readingsOf(row).map(alone) : readingsOf(row),
					...(waiting.includes(row.id) ? { toReplay: true as const } : {}),
				},
			];
		}),
		...(asked === "judged" ? { answers: { length: { yes: 19, of: 24 } } } : {}),
		...(verdicts
			? {
					comparison: {
						...comparison,
						a: "original",
						b: "original",
						selfCheck: true,
						verdicts,
					},
				}
			: {}),
	};
};
interface OriginalAt {
	/** Its judges are at it, or done; none where there is no question yet. */
	asked?: "judging" | "judged";
	verdicts?: CriterionVerdict[];
	/** The rows with a replay still to come. */
	waiting?: readonly string[];
	/** Cases played since, no replay of them asked. */
	played?: number;
}

const details: Record<string, ComparisonDetail> = {
	"/api/comparisons/21": {
		...comparedAs(21, underSix, few, fewVerdicts),
		fewCases:
			"Only 3 cases. This can be luck. Try it on more: 6 cases of this experiment are left.",
	},
	...Object.fromEntries(
		[11, 12, 13, 14].map((n) => [
			`/api/comparisons/${n}`,
			comparedAs(n, fromSix, many, manyVerdicts),
		]),
	),
	"/api/experiments/1/versions/v4": replaysOf(fromSix, "v4", many, 12),
	"/api/experiments/2/versions/v2": replaysOf(underSix, "v2", few, 4),
	"/api/experiments/1/versions/original": original(8, {
		asked: "judged",
		verdicts: itself,
	}),
	"/api/experiments/2/versions/original": original(3, { asked: "judging" }),
	"/api/experiments/7/versions/original": original(2, {
		waiting: ["p6"],
		played: 1,
	}),
	"/api/experiments/8/versions/original": original(0),
	"/api/experiments/9/versions/original": original(0),
	"/api/experiments/10/versions/original": original(8, { asked: "judging" }),
	"/api/experiments/11/versions/original": original(8, {
		asked: "judged",
		verdicts: itself,
	}),
};

const PICKED_OF = 16;
/** How far an interval goes each side of its score, by the cases judged: the whole scale on one or two. */
const REACH: Record<number, number> = { 1: 1, 2: 1, 6: 0.21 };

/** A version tried on picked cases alone, so many of them judged (runs-cases-waves#D43): the judges still at work up to one. */
export function pickedMomentOf(count: number): (path: string) => unknown {
	const isAtWork = count < 2;
	const tried = judged(Math.max(count, 2), false);
	const held = isAtWork ? judged(count, false) : tried;
	const reach = REACH[count] ?? 0;
	const value =
		held.pairs.reduce(
			(sum, { readings }) => sum + (readings[0]?.bShare ?? 0),
			0,
		) / Math.max(1, held.pairs.length);
	const verdictOf = (
		criterion: CriterionVerdict,
		its: Partial<CriterionVerdict>,
	): CriterionVerdict => ({
		...criterion,
		...its,
		deltas: held.cases.map((each) => ({ case: each.case, delta: 0.5 })),
		n: count,
		cases: count,
	});
	const verdicts = [
		verdictOf(tone, {
			winRate: {
				value,
				low: Math.max(0, value - reach),
				high: Math.min(1, value + reach),
			},
			went: held.went,
			moved: { up: count, down: 0 },
			standing: count < 6 ? "no clear difference" : "better",
		}),
		verdictOf(length, {
			difference: { value: 0, low: -reach, high: reach },
			went: { better: 0, same: count * REPLAYS, worse: 0 },
			moved: { up: 0, down: 0 },
			guardrail: true,
			standing: "no clear difference",
		}),
	];
	const of = tried.pairs.length;
	const progress = {
		doing: "judging" as const,
		done: held.pairs.length,
		of,
		startedAt: minute(12),
	};
	const picked = (its: ComparisonDetail): ComparisonDetail => ({
		...its,
		untried: judged(PICKED_OF, false)
			.cases.slice(tried.cases.length)
			.map(({ case: name, recorded }) => ({
				case: name,
				original: "replayed" as const,
				...(recorded ? { recorded } : {}),
			})),
		cases: its.cases.map((each) => ({ ...each, picked: true as const })),
	});
	const stage: Stage = {
		...judgedStage("v1", of, of),
		...(isAtWork
			? {
					words: "judging v1",
					done: progress.done,
					times: [
						timed(2, "v1 replays", of, 6),
						{
							at: 3,
							name: "judging",
							done: progress.done,
							of,
							startedAt: minute(12),
						},
					],
				}
			: {}),
	};
	const its: OverviewExperiment = {
		...underSix,
		cases: PICKED_OF,
		recorded: PICKED_OF,
		...(isAtWork
			? {
					now: {
						what: "judging" as const,
						on: "v1",
						since: progress.startedAt,
						done: progress.done,
						of,
					},
					stage,
				}
			: {}),
		versions: [
			versionNamed("original", { stage: originalStage }),
			versionNamed("v1", {
				why: "asks for the start date first",
				...(count ? { result: 21 } : { unjudged: true as const }),
				stands: Array.from({ length: PICKED_OF }, (_, at) =>
					at >= tried.cases.length
						? "not tried"
						: isAtWork && at >= count
							? "replayed"
							: "judged",
				),
				...(isAtWork ? { inRound: tried.cases.map((each) => each.case) } : {}),
				...(isAtWork ? { progress } : {}),
				stage,
			}),
		],
		comparisons: count
			? underSix.comparisons.map((each) => ({ ...each, verdicts }))
			: [],
	};
	const answers: Record<string, unknown> = {
		"/api/experiments-listed": { ...overview, experiments: [its] },
		"/api/comparisons/21": picked(comparedAs(21, its, tried, verdicts)),
		"/api/experiments/2/versions/v1": picked(replaysOf(its, "v1", tried, of)),
		"/api/experiments/2/versions/original": original(3),
	};
	return (path) => answers[path];
}

const replayOf = (id: string, name: string, on: string): SampleView =>
	({
		id: `exp:1/${name}/${on}/${id}`,
		case: name,
		version: on,
		commit: "7d02b11aaaa",
		cost: 0.01,
		ms: 2100,
		calls: [],
		nodes: [
			{
				node: "write",
				output: `You can start on 2 February if the clinic confirms by 10 January, else on 1 March. (${on}, ${id})`,
			},
		],
	}) as unknown as SampleView;

const PAIR = /^(.*)\/pairs\/(p\d+)$/;

/** What an experiments path answers; none for any other. */
export function momentAnswerOf(path: string): unknown {
	if (path === "/api/experiments-listed") return overview;
	if (details[path]) return details[path];
	const [, of = "", id = ""] = PAIR.exec(path) ?? [];
	const held = details[of];
	const row = held?.pairs.find((each) => each.id === id);
	if (!held || !row) return undefined;
	const at = Number(id.slice(1)) - 1;
	const said = SAID[Math.floor(at / REPLAYS) % SAID.length];
	return {
		id,
		case: row.case,
		sources: { messages: [{ role: "user", content: said }] },
		...(row.toReplay ? {} : { a: replayOf(id, row.case, held.a) }),
		...(held.a !== held.b
			? { b: replayOf(id, row.case, held.b) }
			: row.replays?.[1]
				? { b: replayOf(`p${at + 2}`, row.case, held.b) }
				: {}),
		judgements: [],
	} satisfies PairDetail;
}
