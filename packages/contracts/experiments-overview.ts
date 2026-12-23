// What the page reads of the experiments: each with its versions, its comparisons' results and its best version so far; one
// in a line, as the index lists every project's; and what one is made of. Read-only, worked out from the records (AGENTS.md
// rule 0f).

import type {
	CaseInterval,
	CriterionStanding,
	GuardrailState,
} from "./comparison";
import type { Decision } from "./decision";
import type { ExperimentPhase, ExperimentState } from "./experiment";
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
	/** The cases those conversations hold: where as many as `n`, each is one case, counted as cases (as the CLI's). */
	cases?: number;
	moved?: { up: number; down: number };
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

/**
 * Where an experiment, or one of its versions, stands (T50): one of five stages (0 dry run, 1 the original's replays, 2 a
 * version's replays, 3 judging, 4 the confirmation; 5 ended), how far, in words. Worked out once by the instance; the
 * page and the CLI's answers read these words, so they never disagree.
 */
export interface ExperimentStage {
	at: 0 | 1 | 2 | 3 | 4 | 5;
	done?: number;
	of?: number;
	/** What `done` and `of` count. */
	unit?: "cases" | "replays" | "judgments";
	words: string;
	/** While under way: when `done` last moved; a rate limit's next try. */
	since?: string;
	nextTry?: string;
	/** Judge files waiting for the judging agent, and its line: `3 judge files waiting: gbench judge`, as the brief says it
	 * (V2-29). */
	waiting?: string;
	/**
	 * What stopped it where it stands: a refusal, a stop or an error, as its line answered; that answer's next line, and who
	 * acts on it: the person (a yes, an `ask:` line) or their agent; `at`, ISO, when it stopped (D2-6: the stopped box's tip);
	 * `goesOn` when that next line goes on from where it stopped, as typed (a no-progress stop's): it is the Next, before
	 * any judge files waiting (D5-2).
	 */
	halt?: {
		cause: string;
		next?: string;
		who: "agent" | "person";
		at?: string;
		goesOn?: true;
	};
	/** The track's stages begun so far, each timed by its records (T149): the page's second line in each stage box. */
	times?: StageTimes[];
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
	at: 1 | 2 | 3 | 4;
	/** `original replays`, `v3 replays`, `judging`, `confirmation`: the names the track's boxes carry. */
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
	/** ISO: under way and begun on an earlier line, when the line at work began: its time so far counts from it (V8-8). */
	lineStartedAt?: string;
	/** The same count by wave, once there are several. */
	waves?: { done: number; of: number }[];
	/** Done over more than one line, how many: no one duration is said across them (V8-8). */
	lines?: number;
}

/** A case as one wave added it: the replays asked of it before, and those it was brought to. */
export interface WaveCase {
	case: string;
	from: number;
	to: number;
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
	/** What each line that added cases or replays added, once there are several. */
	waves?: WaveCase[][];
	/** Set aside: judged no more, never the best; `rubric`, the questions its results are from. */
	setAside?: { rubric?: number };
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
}

/** An experiment with its versions and comparisons, every result on it. */
export interface OverviewExperiment extends ExperimentLine {
	/** The step it works on, and the one finally seen. */
	step: string;
	final?: string;
	/** Those its versions were asked to run on and those held back; `recorded`, all it can take, where they grow as asked. */
	cases: number;
	recorded?: number;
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

/** `20 runs, none usable as a case (store capture idle: no hook.json in C:/app)`: the CLI's line and the page's, one wording. */
export const unkeptWordsOf = ({ runs, why }: { runs: number; why: string }) =>
	`${runs} run${runs === 1 ? "" : "s"}, none usable as a case (${why})`;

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
	/** Once checked: the recordings it can take its cases from, those too old to replay. */
	checked?: {
		of: number;
		conversations: number;
		stale: number;
		/** Namespaces a replay read outside the seed. */
		outside: string[];
	};
	/** In dollars: about what one case costs, once checked; what the person gave. */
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
