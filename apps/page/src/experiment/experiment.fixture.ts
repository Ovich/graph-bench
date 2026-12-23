// A made-up experiment as the page reads it: v2 and v3 against the original, v3 confirmed, on three cases of two conversations.
import type {
	ComparisonDetail,
	CriterionVerdict,
	ExperimentSetup,
	ExperimentState,
	OverviewExperiment,
	OverviewVersion,
	PoolGraph,
	RubricCriterion,
} from "@graph-bench/contracts";

const AT = "2026-12-18T11:00:00.000Z";

export const tone: CriterionVerdict = {
	reading: "tone",
	grader: "pairwise",
	nodes: ["write"],
	answered: { count: 12, of: 12 },
	n: 6,
	cases: 6,
	needed: 6,
	moved: { up: 5, down: 1 },
	winRate: { value: 0.83, low: 0.54, high: 1 },
	standing: "better",
	deltas: [],
};

export const length: CriterionVerdict = {
	...tone,
	reading: "length",
	grader: "programmatic",
	nodes: ["write"],
	answered: { count: 0, of: 0 },
	moved: { up: 0, down: 3 },
	winRate: undefined,
	difference: { value: -0.5, low: -0.78, high: -0.22 },
	standing: "no clear difference",
	guardrail: "breached",
	failsNow: [{ case: "r4", before: "3/3", now: "0/3" }],
};

export const questions: RubricCriterion[] = [
	{
		name: "tone",
		asks: "Which reads warmer?",
		grader: "pairwise",
		nodes: ["write"],
	},
	{
		name: "length",
		asks: "words 10-45",
		grader: "programmatic",
		nodes: ["write"],
		check: "words 10-45",
		guardrail: true,
	},
];

export const versionNamed = (
	name: string,
	more: Partial<OverviewVersion> = {},
): OverviewVersion => ({
	name,
	original: name === "original",
	commit: `${name}aaaaaaaaa`,
	...more,
});

const compared = (n: number, a: string, b: string, more = {}) => ({
	n,
	at: AT,
	a,
	b,
	verdicts: [tone, length],
	...more,
});

export const experiment: OverviewExperiment = {
	n: 1,
	question: "Is the reply warmer?",
	phase: "running",
	at: AT,
	best: {
		version: "v3",
		results: [
			{
				criterion: "tone",
				standing: "better",
				asked: { asks: "Which reads warmer?", grader: "pairwise" },
			},
			{ criterion: "length", standing: "worse" },
		],
	},
	step: "agent/write",
	cases: 6,
	heldBack: 0,
	heldBackCases: 0,
	workedOn: 0,
	spent: 0.42,
	questions,
	versions: [
		versionNamed("original"),
		versionNamed("v2", { why: "warmer words", result: 6 }),
		versionNamed("v3", {
			why: "warmer, and shorter",
			result: 3,
			decided: { kind: "confirmed", reason: "held on the rest" },
		}),
	],
	comparisons: [
		compared(6, "original", "v2"),
		compared(5, "original", "v3", { set: "test" }),
		compared(4, "v2", "v3"),
		compared(3, "original", "v3"),
		compared(2, "original", "v2"),
	],
};

/** Three cases: two of one conversation that cancel out, one alone that went down. */
export const cases: ComparisonDetail["cases"] = [
	{ name: "c1", conversation: "t1", delta: 1 },
	{ name: "c2", conversation: "t1", delta: -1 },
	{ name: "c3", conversation: "t2", delta: -0.5 },
].map(({ name, conversation, delta }) => ({
	case: name,
	conversation,
	pairs: 1,
	deltas: [{ reading: "tone", delta }],
	spread: { value: 0 },
	unstable: false,
}));

export const detail = {
	a: "original",
	b: "v3",
	conversations: 2,
	comparison: {
		n: 3,
		address: "compare:3",
		experiment: 1,
		a: "original",
		b: "v3",
		selfCheck: false,
		at: AT,
		pairs: 3,
		cases: 3,
		threads: 2,
		files: [],
		judgments: { done: 0, of: 0 },
		verdicts: [tone, length],
		confidence: 0.95,
		rubric: 1,
		rubricNow: 1,
		tried: 2,
		leftOut: [],
		checksFailed: [],
	},
	experiment: {
		n: 1,
		address: "exp:1",
		question: "Is the reply warmer?",
		phase: "running",
		opened: AT,
		workOn: "agent/write",
		by: {},
		disputed: [],
		cases: { tuning: { count: 3, threads: 2, needed: 6 } },
		versions: [],
		spent: 0.42,
		samples: { own: 12, reused: 0 },
		decisions: [],
		rubric: { criteria: questions, at: AT },
		rubrics: [],
	} satisfies ExperimentState,
	versions: {
		b: {
			name: "v3",
			ref: "wt/warm",
			commit: "7d02b11aaaa",
			why: "warmer, and shorter",
			original: false,
			changes: [{ path: "prompts/write.md", added: 4, removed: 1 }],
		},
	},
	node: { name: "write", graph: "agent" },
	sentWith: { model: "claude-haiku-5-5", effort: "low" },
	pairs: ["c1", "c2", "c3"].map((name, at) => ({
		id: `p${at + 1}`,
		case: name,
		readings: [
			{
				reading: "tone",
				grader: "pairwise",
				bShare: [1, 0, 0.25][at],
			},
		],
	})),
	cases,
} satisfies ComparisonDetail;

const withNobody = questions.map(({ name, grader }) => ({
	reading: name,
	grader,
	pending: true as const,
}));

/** `v4` before any judge was asked: every case and pair is there, the last one's replay still to come. */
export const replayed: ComparisonDetail = {
	a: "original",
	b: "v4",
	experiment: detail.experiment,
	versions: {},
	pairs: [
		{ id: "p1", case: "c1", readings: withNobody },
		{ id: "p2", case: "c1", readings: withNobody },
		{ id: "p3", case: "c2", toReplay: true, readings: withNobody },
	],
	cases: cases.slice(0, 2).map((each) => ({ ...each, deltas: [] })),
	conversations: 1,
};

/** The pool as JOBAPP's intake fills it (prototype setup-progress), at a moment: none kept, 3 kept, 14 kept. */
export const poolAt = (kept: 0 | 3 | 14): PoolGraph[] => {
	const at = "2026-12-18T10:58:00.000Z";
	const nested = {
		from: { app: 2, server: 0 },
		tags: {},
		stale: 0,
		lastKept: "2026-12-18T10:29:00.000Z",
	};
	const none = { kept: 0, from: { app: 0, server: 0 }, tags: {}, stale: 0 };
	if (kept === 0)
		return ["intake", "application", "profile_reading"].map((graph) => ({
			graph,
			...none,
		}));
	return [
		kept === 3
			? {
					graph: "intake",
					kept,
					from: { app: 3, server: 0 },
					tags: { stage: { empty: 2, partial: 1, full: 0 } },
					stale: 0,
					lastKept: at,
				}
			: {
					graph: "intake",
					kept,
					from: { app: 12, server: 2 },
					tags: {
						stage: { empty: 5, partial: 9, full: 0 },
						lang: { en: 11, fr: 3 },
						turn: { 1: 10, 2: 4 },
					},
					stale: 1,
					lastKept: at,
				},
		{ graph: "application", kept: 2, ...nested },
		{ graph: "profile_reading", kept: 2, inside: "application", ...nested },
	];
};

/** intake's experiment as `start --dry-run` drafted it, then at each later step. */
const drafted: ExperimentSetup = {
	file: "experiments/intake.yaml",
	graph: "intake",
	goal: "intake should place every result the CV states, nothing invented",
	at: "2026-12-18T10:43:00.000Z",
	done: 1,
	drafted: {
		at: "2026-12-18T10:43:00.000Z",
		kept: 14,
		models: ["claude-haiku-5-5"],
	},
	questions: { written: 0, of: 2, better: 1, mustNotWorsen: 1 },
	budget: {},
};

export const setupAt = (
	done: ExperimentSetup["done"],
	more: Partial<ExperimentSetup> = {},
): ExperimentSetup => ({
	...drafted,
	done,
	...(done >= 2 && { questions: { ...drafted.questions, written: 2 } }),
	...(done >= 3 && {
		at: "2026-12-18T10:58:00.000Z",
		checked: {
			chosen: 13,
			of: 14,
			stale: 1,
			outside: ['["preferences"]'],
			balance: {
				key: "stage",
				values: [
					{ value: "empty", chosen: 5, wanted: 8, kept: 5 },
					{ value: "partial", chosen: 8, wanted: 8, kept: 9 },
					{ value: "full", chosen: 0, wanted: 8, kept: 0 },
				],
			},
		},
		budget: { needed: 0.4 },
	}),
	...(done >= 4 && { budget: { needed: 0.4, given: 5 } }),
	...more,
});
