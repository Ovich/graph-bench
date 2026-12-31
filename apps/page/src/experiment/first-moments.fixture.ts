// The eight moments of an experiment before its first version (runs-cases-waves#D36), as the bench answers at each: a
// made-up shop's bot on three cases. Read by the unit test and by the browser's.
import type {
	CaseRecorded,
	ComparisonDetail,
	ExperimentStage,
	NowDoing,
	OverviewExperiment,
	PairReadingSummary,
	PairRow,
	RubricCriterion,
	StageTimes,
	VersionProgress,
} from "@graph-bench/contracts";
import {
	type ExperimentsWhole,
	detail as judged,
	tone,
} from "./experiment.fixture";

export const MOMENTS = [
	"installed",
	"goal",
	"runs",
	"budget",
	"replay",
	"ask",
	"judge",
	"ready",
] as const;
export type Moment = (typeof MOMENTS)[number];

export interface FirstMoment {
	overview: ExperimentsWhole;
	/** The original's own reading; none while the project has no experiment. */
	detail?: ComparisonDetail;
	/** What the project may spend and did; none before a budget. */
	spending?: { dollars: number; spent: number };
	hasApp: boolean;
}

const QUESTIONS: RubricCriterion[] = [
	{
		name: "says-the-date",
		asks: "Does it say when the order arrives?",
		grader: "yes or no",
		nodes: ["reply"],
	},
	...["stays-polite", "invents-nothing"].map(
		(name): RubricCriterion => ({
			name,
			asks: name === "stays-polite" ? "Is it polite?" : "Is all of it true?",
			grader: "yes or no",
			nodes: ["reply"],
			guardrail: true,
		}),
	),
];

const CASES = [
	{
		name: "late-order",
		shows: "when an order on its way arrives",
		opens: "Where is my order?",
		turns: 3,
	},
	{
		name: "charged-twice",
		shows: "two charges for one order",
		opens: "I was charged twice for the same shoes",
		turns: 4,
	},
	{
		name: "new-address",
		shows: "a change once the order left",
		opens: "Can I still change the address?",
		turns: 3,
	},
];
/** What the original's three replays of each say on each question: 1 yes, 0 no. */
const ANSWERS = [
	[
		[0, 0, 0],
		[1, 1, 1],
		[1, 1, 1],
	],
	[
		[0, 1, 0],
		[1, 1, 1],
		[1, 0, 1],
	],
	[
		[0, 0, 0],
		[1, 1, 1],
		[1, 1, 1],
	],
];

/** `now`: when it is read, so that its clocks stand at the drawing's. */
export function firstMoment(moment: Moment, now = Date.now()): FirstMoment {
	const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
	const nth = MOMENTS.indexOf(moment);
	const isAt = (from: Moment) => nth >= MOMENTS.indexOf(from);
	if (moment === "installed")
		return { overview: { experiments: [] }, hasApp: true };
	const filled = isAt("budget") ? 3 : moment === "runs" ? 2 : 0;
	const criteria = isAt("judge") ? QUESTIONS : [];
	const replaysIn = isAt("ask") ? 9 : moment === "replay" ? 5 : 0;
	const answersIn = isAt("ready") ? 9 : moment === "judge" ? 1 : 0;
	const times = (
		at: StageTimes["at"],
		done: number,
		of: number,
		from: number,
		to?: number,
	): StageTimes => ({
		at,
		name: "",
		done,
		of,
		startedAt: ago(from),
		...(to === undefined ? {} : { endedAt: ago(to) }),
	});
	const start = { startedAt: ago(200), endedAt: ago(190) };
	const stage: ExperimentStage | undefined = isAt("judge")
		? {
				at: 3,
				words: "original judged",
				done: isAt("ready") ? 9 : 4,
				of: 9,
				unit: "replays judged",
				start,
				times: [
					times(1, 9, 9, 190, 130),
					isAt("ready") ? times(3, 9, 9, 80, 30) : times(3, 4, 9, 14),
				],
			}
		: isAt("replay")
			? {
					at: 1,
					words: "original replays",
					done: replaysIn,
					of: 9,
					unit: "replays",
					start,
					times: [
						moment === "replay" ? times(1, 5, 9, 20) : times(1, 9, 9, 190, 130),
					],
				}
			: undefined;
	const progress: VersionProgress | undefined =
		moment === "replay"
			? { doing: "replaying", done: 5, of: 9, startedAt: ago(20) }
			: moment === "judge"
				? { doing: "judging", done: 4, of: 9, startedAt: ago(14) }
				: undefined;
	/** Two are out at once; while judging, four are judged: its first case's, and the first replay of the next. */
	const unfinished: NonNullable<NowDoing["replays"]> = [1, 2, 3].flatMap(
		(replay) =>
			CASES.flatMap(({ name }, at) => {
				const nth = (replay - 1) * 3 + at;
				const is =
					moment === "judge"
						? at > 1 || (at === 1 && replay > 1)
							? "to judge"
							: undefined
						: (["running", "running", "next"] as const)[nth - replaysIn];
				return is ? [{ on: "original", case: name, replay, is }] : [];
			}),
	);
	const experiment: OverviewExperiment = {
		n: 1,
		question: "Replies say when the order arrives",
		phase: "running",
		at: ago(10),
		step: "support/reply",
		cases: isAt("replay") ? 3 : 0,
		recorded: filled,
		everyCase: CASES.map(({ name, shows, opens }, at) => ({
			case: name,
			shows,
			...(at < filled ? { run: `support/r${at + 4}`, opens } : {}),
		})),
		spent: 0,
		questions: criteria,
		versions: [
			{
				name: "original",
				original: true,
				commit: "a41c9e2aaaa",
				...(stage ? { stage } : {}),
				...(progress ? { progress } : {}),
				...(stage
					? {
							stands: CASES.map((_, at) =>
								// none has its third replay yet
								moment === "replay"
									? "in this wave"
									: isAt("ready") || (moment === "judge" && at === 0)
										? "judged"
										: "replayed",
							),
						}
					: {}),
			},
		],
		comparisons: [],
		...(moment === "budget"
			? { yourTurn: { kind: "budget" as const, cases: 3, dollars: 0.02 } }
			: {}),
		...(stage && progress
			? {
					stage,
					now: {
						what: moment === "judge" ? "judging" : "replaying",
						on: "original",
						since: progress.startedAt ?? "",
						done: progress.done,
						of: progress.of,
						replays: unfinished,
					},
				}
			: {}),
		...(isAt("ask") && moment !== "judge" ? { nextToCome: "v1" } : {}),
	};
	const recordedOf = ({
		opens,
		turns,
	}: (typeof CASES)[number]): CaseRecorded => ({
		opens,
		said: opens,
		turns,
		at: ago(600),
	});
	const answerOn = (at: number, k: number, replays: number[]) =>
		criteria.map(({ name }, on): PairReadingSummary => {
			const [a, b] = replays.map((replay) => ANSWERS[at]?.[on]?.[replay - 1]);
			// its first case is judged first
			const isIn = moment !== "judge" || at === 0;
			return {
				reading: name,
				grader: "yes or no",
				...(isIn
					? { a, ...(b === undefined ? {} : { b }) }
					: { pending: true }),
			};
		});
	const pairs: PairRow[] = isAt("replay")
		? CASES.flatMap(({ name }, at) =>
				[[1, 2], [3]].map((replays, k): PairRow => {
					// the first replay of each, then the second
					const isIn = (replay: number) => (replay - 1) * 3 + at < replaysIn;
					return {
						id: `p${at * 3 + (k ? 3 : 1)}`,
						case: name,
						replays,
						...(replays.every(isIn) ? {} : { toReplay: true as const }),
						...(replays.filter(isIn).length === 1 && replays.length === 2
							? { oneOfTwo: "in" as const }
							: moment === "judge" && at === 1 && k === 0
								? { oneOfTwo: "judged" as const }
								: {}),
						readings: answerOn(at, k, replays),
					};
				}),
			)
		: [];
	const detail: ComparisonDetail = {
		a: "original",
		b: "original",
		experiment: {
			...judged.experiment,
			workOn: "support/reply",
			final: undefined,
			rubric: { ...judged.experiment.rubric, criteria },
			rubrics: [],
		},
		versions: {},
		...(answersIn
			? {
					comparison: {
						...judged.comparison,
						a: "original",
						b: "original",
						selfCheck: true,
						verdicts: criteria.map(({ name, guardrail }) => ({
							...tone,
							reading: name,
							grader: "yes or no" as const,
							nodes: ["reply"],
							standing: "no clear difference" as const,
							winRate: undefined,
							...(guardrail ? { guardrail } : {}),
						})),
					},
				}
			: {}),
		pairs,
		cases: CASES.slice(0, filled).map((each) => ({
			case: each.name,
			pairs: 0,
			deltas: [],
			spread: { value: 0 },
			unstable: false,
			recorded: recordedOf(each),
		})),
		conversations: filled,
		...(moment === "ready"
			? {
					answers: {
						"says-the-date": { yes: 1, of: 9 },
						"stays-polite": { yes: 9, of: 9 },
						"invents-nothing": { yes: 8, of: 9 },
					},
				}
			: {}),
	};
	return {
		overview: { experiments: [experiment] },
		detail,
		hasApp: true,
		...(isAt("replay")
			? { spending: { dollars: 2, spent: isAt("ask") ? 0.02 : 0.01 } }
			: {}),
	};
}
