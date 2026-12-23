// What the page reads of the experiments: each with its versions, its comparisons' results and its best version so far; one
// in a line, as the index lists every project's; and what one is made of. Read-only, worked out from the records (AGENTS.md
// rule 0f).

import type {
	CaseInterval,
	CriterionStanding,
	GuardrailState,
	VerdictUnit,
} from "./comparison";
import type { Decision } from "./decision";
import type { ExperimentPhase, ExperimentState } from "./experiment";
import type { MainResult, RoundView } from "./rounds";
import type {
	CriterionAsked,
	CriterionGrader,
	RubricCriterion,
} from "./rubric";

/** One question's result as a mark is drawn from it. */
export interface OverviewVerdict {
	/** The question's name. */
	reading: string;
	grader: CriterionGrader;
	standing: CriterionStanding;
	winRate?: CaseInterval;
	difference?: CaseInterval;
	guardrail?: GuardrailState;
	/** What it counts (its conversations) and how many of them went up and down: the verdict told in a line. */
	n?: number;
	/** The cases those conversations hold. */
	cases?: number;
	moved?: { up: number; down: number };
	/** What `n` counts (CriterionVerdict's): the page says it in the CLI's unit. */
	unit?: VerdictUnit;
	/** V5-4: how many of what it counts a result needs, for why too few can't tell (CriterionVerdict's). */
	needed?: number;
	/** T14: the original against itself on it, and whether its result lies inside that (CriterionVerdict's). */
	spread?: { low: number; high: number };
	withinSpread?: true;
	/** C3-2-13: the cases the version gave the original's outputs on (CriterionVerdict's). */
	identicalCases?: { count: number; of: number };
}

/** Two versions compared; a version's own comparisons are those it is `b` of. */
export interface OverviewComparison {
	n: number;
	at: string;
	a: string;
	b: string;
	/** What it was drawn on, to confirm on; absent: the cases worked on. */
	set?: "test" | "fresh";
	verdicts: OverviewVerdict[];
}

/** How far a version's replays, or its judges' answers, are in while a line is under way. */
export interface VersionProgress {
	/** Replays waiting on the model's rate limit are still replaying, said so (T45). */
	doing: "replaying" | "waiting on the rate limit" | "judging";
	done: number;
	of: number;
}

/** The stages of an experiment's track, in their order: the dry run, the original's replays, a version's, its judging, the
 * held-back check; then ended. */
export type StageKind =
	| "dry-run"
	| "original-replays"
	| "version-replays"
	| "judging"
	| "held-back-check"
	| "ended";

export const STAGE_ORDER: readonly StageKind[] = [
	"dry-run",
	"original-replays",
	"version-replays",
	"judging",
	"held-back-check",
	"ended",
];

/** A stage's place on the track, `at` on the wire: 0 the dry run up to 5 ended. */
export type StageAt = 0 | 1 | 2 | 3 | 4 | 5;

export const stageAtOf = (kind: StageKind): StageAt =>
	STAGE_ORDER.indexOf(kind) as StageAt;

/** The names the track's boxes carry: `original replays`, `v3 replays`, `judging`, `held-back check`. */
export const stageNameOf = (kind: StageKind, version = "the version"): string =>
	({
		"dry-run": "dry run",
		"original-replays": "original replays",
		"version-replays": `${version} replays`,
		judging: "judging",
		"held-back-check": "held-back check",
		ended: "ended",
	})[kind];

/** How many of a stage's items are in, of those it asks. */
export interface StageCount {
	done: number;
	of: number;
}

/**
 * Where an experiment, or one of its versions, stands (T50): one of the stages of `STAGE_ORDER`, how far, in words. Worked
 * out once by the instance; the page and the CLI's answers read these words, so they never disagree.
 */
export interface ExperimentStage {
	kind: StageKind;
	/** `kind`'s place on the track (`stageAtOf`), kept for readers of the number. */
	at: StageAt;
	/** The round's counts (`roundOf`): its replays and its judgments as far as it stands. */
	replays?: StageCount;
	judgments?: StageCount;
	/** The stage's own count, `replays` or `judgments` as it stands at: kept for readers of these. */
	done?: number;
	of?: number;
	/** What `done` and `of` count. */
	unit?: "cases" | "replays" | "judgments";
	words: string;
	/** `words` up to the count, `judging v2 · 40 of 72 judgments`, without what follows it (its pace, the rate limit,
	 * `stopped`); none when all is in. The page keeps room for it with the widest pace; the brief says it halted. */
	countWords?: string;
	/** While under way: when `done` last moved; a rate limit's next try. */
	since?: string;
	nextTry?: string;
	/** Judge files waiting for the judging agent, and its line: `3 judge files waiting: gbench judge`, as the brief says it
	 * (V2-29). */
	waiting?: string;
	/**
	 * What stopped it where it stands: a refusal, a stop or an error, as its line answered; that answer's next line, and who
	 * acts on it: the person (a yes, an `ask:` line) or their agent; `at`, ISO, when it stopped (D2-6: the stopped box's tip).
	 */
	halt?: { cause: string; next?: string; who: "agent" | "person"; at?: string };
	/** The track's stages begun so far, each timed by its records (T149): the page's second line in each stage box. */
	times?: StageTimes[];
	/** The wave under way of the version's round: `wave 2 of 3` (sequential-testing §3.4). */
	wave?: { k: number; of: number };
}

/** How long a count under way has left, and how that was told (T150): the page's tooltip says `how`. */
export interface StageTimeLeft {
	/** `about 15 min left`, `under a minute left`, `estimating…` before 2 are in. */
	words: string;
	/** `19 replays to go at 1.3 a minute (the last 5 min)`, `told once 2 replays are in`. */
	how: string;
}

/** One stage of the track as its records time it (T149); a time not recorded (older records) is absent, never guessed. */
export interface StageTimes {
	kind: StageKind;
	/** `kind`'s place on the track, kept for readers of the number. */
	at: 1 | 2 | 3 | 4;
	/** `stageNameOf(kind, version)`. */
	name: string;
	done: number;
	of: number;
	/** ISO: its first replay sent, or its judge files drawn. */
	startedAt?: string;
	/** ISO: its last one in, once all are. */
	endedAt?: string;
	/** Replays reused from an earlier experiment, none of this one's time: the box says `reused` (D2-6). */
	reused?: number;
	/** While under way. */
	left?: StageTimeLeft;
}

/** `under a minute`, `21 min`, `1 h 5 min`: how long a stage or a round took, or has so far; the CLI's and the page's. */
export function durationWords(ms: number): string {
	const minutes = Math.round(ms / 60_000);
	if (minutes < 1) return "under a minute";
	return minutes < 60
		? `${minutes} min`
		: `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}

export interface OverviewVersion {
	name: string;
	original: boolean;
	commit: string;
	/** Its last commit's subject. */
	why?: string;
	/** The comparison its result is read from: with the original, on the cases worked on. */
	result?: number;
	/** It is being replayed, or was, and no judge said anything of it yet: its cases can be read. */
	unjudged?: true;
	/** What `finish` last found of it. */
	decided?: Pick<Decision, "kind" | "reason">;
	progress?: VersionProgress;
	/** Where it stands; absent for the original and a version never replayed. */
	stage?: ExperimentStage;
	/** Set aside: judged no more, never the best; `rubric`, the questions its results are from. */
	setAside?: { rubric?: number };
	/** Its round in waves, once one began; and its main question's result, for the list's chart. */
	round?: RoundView;
	main?: MainResult;
}

/** An experiment in one line, as a list of them shows it. */
export interface ExperimentLine {
	n: number;
	question: string;
	phase: ExperimentPhase;
	/** When something last came in. */
	at: string;
	/** Once ended: by `finish`, or by another experiment that took its place. */
	ended?: "finished" | "stopped";
	/** Its best version so far, and the questions it is better or worse on; none while nothing reads better. */
	best?: {
		version: string;
		results: {
			criterion: string;
			standing: "better" | "worse";
			/** What it asks; absent once it is asked no more. */
			asked?: CriterionAsked;
		}[];
	};
	/** What is under way on it now, and on which version, in the version's own words. */
	doing?: VersionProgress & { on: string };
	/** Where it stands: its version under way, what stopped it, or how it ended. */
	stage?: ExperimentStage;
	/** The best version's main question, else the version under way's: the list's chart. */
	main?: MainResult;
	/** The held-back confirmations `finish` may still make. */
	confirmationsLeft?: number;
}

/** An experiment with its versions and comparisons, every result on it. */
export interface OverviewExperiment extends ExperimentLine {
	/** The step it works on, and the one finally seen. */
	step: string;
	final?: string;
	/** Those worked on and those held back, and how many of them are held back. */
	cases: number;
	/** The conversations held back to confirm on (T123): the one count of them every verb says; their cases, `heldBackCases`. */
	heldBack: number;
	heldBackCases: number;
	/** The conversations worked on: what the panel counts beside those held back, one unit. */
	workedOn: number;
	spent: number;
	/** The questions in force. */
	questions: RubricCriterion[];
	/** In the order they joined, the original first. */
	versions: OverviewVersion[];
	/** Newest first; a version compared with itself is none of them. */
	comparisons: OverviewComparison[];
	/** Pairs offered to the person to label, still without their labels. */
	toLabel?: number;
}

/** A served graph's cases kept, the pool an experiment chooses from (store-capture §3a). */
export interface PoolGraph {
	graph: string;
	/** Entries: an identical input with an identical seed is one, so a graph's runs can be more. */
	kept: number;
	/** How many came from the app (`gbench record <app command>`), how many through a graph server, how many from
	 * `run --seed`, when any (T83). */
	from: { app: number; server: number; seeded?: number };
	/** The served graph it ran inside, for one only ever invoked nested. */
	inside?: string;
	/** By tag key, each value with how many entries carry it; `{}` with no tags program (CLI decision 8). */
	tags: Record<string, Record<string, number>>;
	/** Recorded under an older `dataVersion`: never replayed. */
	stale: number;
	lastKept?: string;
	/** T51: none kept while it has runs: how many, and why none became a case. */
	unkept?: { runs: number; why: string };
}

/** `20 runs, none kept as a case (store capture idle: no hook.json in C:/app)`: the CLI's line and the page's, one wording. */
export const unkeptWordsOf = ({ runs, why }: { runs: number; why: string }) =>
	`${runs} run${runs === 1 ? "" : "s"}, none kept as a case (${why})`;

/**
 * V5-2: `exp:2 has no v1: its versions: original`, when the experiment holds no version of that name (its original read
 * as `original` too); none when it holds it. One resolver for `show exp:<n>/<version>` and the page's version place.
 */
export function versionMissOf(
	experiment: {
		n: number;
		versions: readonly Pick<OverviewVersion, "name" | "original">[];
	},
	typed: string,
): string | undefined {
	const { n, versions } = experiment;
	const holds = versions.some(
		({ name, original }) =>
			name === typed || (original && typed === "original"),
	);
	return holds
		? undefined
		: `exp:${n} has no ${typed}: its versions: ${versions.map(({ name }) => name).join(", ")}`;
}

/** One value of the key an experiment balances its cases on: chosen of those wanted, and how many the pool keeps. */
export interface BalanceValue {
	value: string;
	chosen: number;
	wanted: number;
	kept: number;
}

/**
 * An experiment `start <graph>` drafted or `start <file> --dry-run` checked, not started yet: its own line until `start` (store-capture §15). Its
 * four steps are drafted, questions written, checked, a budget; `done` 4 is ready to start.
 */
export interface ExperimentSetup {
	/** The experiment file, as the agent types it: `experiments/intake.yaml`. */
	file: string;
	graph: string;
	/** Its `see:`, once written. */
	goal?: string;
	/** When `start <graph>` or `start <file> --dry-run` last read it. */
	at: string;
	done: 1 | 2 | 3 | 4;
	drafted: { at: string; kept: number; models: string[] };
	questions: {
		written: number;
		of: number;
		better: number;
		mustNotWorsen: number;
	};
	/** Once checked: the cases it chose of those kept, and what it could not replay. */
	checked?: {
		chosen: number;
		of: number;
		stale: number;
		/** Namespaces a replay read outside the seed. */
		outside: string[];
		balance?: { key: string; values: BalanceValue[] };
	};
	/** In dollars: about what it costs, once checked; what the person gave. */
	budget: { needed?: number; given?: number };
	/** V5-m4: the ended experiment whose file this is: the setup is a new experiment from it, never that one. */
	after?: number;
}

/** `GET /api/experiments`: newest first. */
export interface ExperimentsOverview {
	experiments: OverviewExperiment[];
	/** Every served graph's cases kept; absent where the records hold no pool. */
	pool?: PoolGraph[];
	/** Experiments drafted or checked, not started; newest first. */
	setups?: ExperimentSetup[];
}

/** The index's `GET /api/experiments`: what each project's records say of its experiments and its budget, by its key. */
export type ProjectsExperiments = Record<
	string,
	{
		experiments: ExperimentLine[];
		budget?: { spent: number; dollars: number };
	}
>;

/** A case as an experiment's setup lists it. */
export interface SetupCase {
	name: string;
	node: string;
	/** `""` at the top level, `<parent>:<task id>` one subgraph level down. */
	namespace: string;
	sourceRun: string;
	calls: number;
	/** Worked on, or held back to confirm on. */
	set: "tuning" | "test";
}

/** `GET /api/experiments/:n/setup`: what an experiment is made of, to look at. */
export interface SetupView {
	experiment: ExperimentState;
	/** The step its cases replay, and its graph. */
	node?: { name: string; graph: string };
	cases: SetupCase[];
	/** How many recorded runs its cases come from. */
	recordings: number;
}

/** The query a project's page is opened with from the index while an experiment is under way (`?at=exp:3`): where it
 * lands when the link names no place of its own after its `#` (W-11). */
export const OPEN_AT_PARAM = "at";
