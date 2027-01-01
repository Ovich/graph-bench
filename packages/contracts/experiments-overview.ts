// What the page reads of the experiments: each with its versions, its comparisons' results and its best version so far; one
// in a line, as the index lists every project's; and what one is made of. Read-only, worked out from the records (AGENTS.md
// rule 0f).

import type {
	CaseInterval,
	CriterionStanding,
	ReplaysWent,
} from "./comparison";
import type { Decision } from "./decision";
import type { ExperimentPhase } from "./experiment";
import type {
	CriterionAsked,
	CriterionGrader,
	HeldRubric,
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
	/** Both versions' average grade, of a question that grades. */
	sides?: { a: number; b: number };
	/** It must not get worse. */
	guardrail?: true;
	/** What it counts (its conversations) and how many of them went up and down: the verdict told in a line. */
	n?: number;
	/** The cases those conversations hold: where as many as `n`, each is one case, counted as cases (as the CLI's). */
	cases?: number;
	moved?: { up: number; down: number };
	/** How its replays went; why there is no verdict (CriterionVerdict's). */
	went?: ReplaysWent;
	noVerdict?: string;
	/** T14: the original against itself on it, drawn at the width of its own replays (CriterionVerdict's). */
	spread?: { low: number; high: number };
	/** C3-2-13: the cases the version gave the original's outputs on (CriterionVerdict's). */
	identicalCases?: { count: number; of: number };
}

/** Two versions compared; a version's own comparisons are those it is `b` of. */
export interface OverviewComparison extends CasesCovered {
	n: number;
	at: string;
	a: string;
	b: string;
	/** On the cases that confirm `b`, which no version had run on; absent: on those worked on. */
	isConfirming?: true;
	verdicts: OverviewVerdict[];
	/** ISO: the first replay its last wave sent; where that sent none, when it was drawn. */
	startedAt?: string;
	/** ISO: its last judgment in, once all are. */
	judgedAt?: string;
	/** The earlier comparisons it replaced, each of its pairs in this one too: none of them is listed. */
	tookOn?: number[];
}

/** How far a version's replays, or its judges' answers, are in while a line is under way. */
export interface VersionProgress {
	/** Replays waiting on the model's rate limit are still replaying, said so (T45). */
	doing: "replaying" | "waiting on the rate limit" | "judging";
	done: number;
	of: number;
	/** ISO: when the line at work began. */
	startedAt?: string;
}

/** What stopped a version's replays, said until a later line of it goes through. */
export interface VersionStop {
	/** Its replays failed in a row or never came back, its server didn't start, or the project's cap was reached. */
	kind: "failed" | "gone" | "not started" | "over the cap";
	/** `stopped · failed 3 in a row, TypeError`, `stopped · 3 replays in a row never came back`, `stopped · server didn't start: ImportError`, `stopped · over the project's cap`. */
	words: string;
	/** Over the cap: the cap, in dollars, that takes what was asked of it to its end. */
	needs?: number;
	/** Its server didn't start: what to do before a line tries it again, `fix the code its log names and commit, then:`. */
	fixFirst?: string[];
	/** The line that goes on after `fixFirst`, its cases and all, the version by its name. */
	line?: string;
	/** ISO: when its line began. */
	startedAt?: string;
	at: string;
}

/**
 * Where an experiment, or one of its versions, stands (T50): one of five stages (0 start, 1 the original's replays, 2 a
 * version's replays, 3 judging, 4 the confirmation; 5 ended), how far, in words. Worked out once by the instance; the
 * page and the CLI's answers read these words, so they never disagree.
 */
export interface ExperimentStage {
	at: 0 | 1 | 2 | 3 | 4 | 5;
	done?: number;
	of?: number;
	/** What `done` and `of` count. */
	unit?: "cases" | "replays" | "replays judged";
	words: string;
	/** While under way: when `done` last moved; a rate limit's next try. */
	since?: string;
	nextTry?: string;
	/** Judge files waiting for the judging panel, and its line: `3 judge files waiting: gbench judge --panel`, as the brief says it
	 * (V2-29). */
	waiting?: string;
	/**
	 * What stopped it where it stands: a refusal, a stop or an error, as its line answered; that answer's next line, and who
	 * acts on it: the person (a yes, an `ask:` line) or their agent; `at`, ISO, when it stopped (D2-6: the stopped box's tip).
	 */
	halt?: {
		cause: string;
		next?: string;
		who: "agent" | "person";
		at?: string;
	};
	/** The track's stages begun so far, each timed by its records (T149): the page's second line in each stage box. */
	times?: StageTimes[];
	/** ISO: the line that first replayed it began, and its first replay sent, none while it starts still; absent where the
	 * records lack them. */
	start?: { startedAt: string; endedAt?: string };
	/** While judged: the answers asked for this wave, by those in. Its bar moves with each, its count once a replay has all
	 * of its own. */
	judgments?: { done: number; of: number };
	/** While a further wave is replayed, what the judging of those before it came to: its box keeps it. */
	judged?: Pick<StageTimes, "done" | "of" | "waves">;
	/** What the confirmation came to, once it is judged and `finish` read it. */
	cameTo?: Decision["kind"];
}

/** How long a count under way has left, and how that was told (T150): the page's tooltip says `how`. */
export interface StageTimeLeft {
	/** `about 15 min left`, `under a minute left`, `estimating…` before 2 are in. */
	words: string;
	/** `19 replays to go at 1.3 a minute (the last 5 min)`, `6 replays to judge, at 12 answers a minute (the last 5 min)`,
	 * `told once 2 replays are in`. */
	how: string;
}

/** One stage of the track as its records time it (T149); a time not recorded (older records) is absent, never guessed. */
export interface StageTimes {
	at: 1 | 2 | 3 | 4;
	/** `original replays` (`v1 replays`, for a version judged against it), `v3 replays`, `judging`, `confirmation`: the names the track's boxes carry. */
	name: string;
	done: number;
	of: number;
	/** ISO: its first replay sent, or its judge files drawn. */
	startedAt?: string;
	/** ISO: its last one in, once all are. */
	endedAt?: string;
	/** Replays reused from an earlier experiment, none of this one's time: the box says `reused` (D2-6); of judging, all of
	 * them, their answers those the same outputs had before. */
	reused?: number;
	/** ISO: the first of its replays sent, when none was sent for this version. */
	reusedFrom?: string;
	/** While under way. */
	left?: StageTimeLeft;
	/** ISO: under way and begun on an earlier line, when the line at work began: its time so far counts from it (V8-8). */
	lineStartedAt?: string;
	/** The same count by wave, once there are several. */
	waves?: { done: number; of: number }[];
	/** Done over more than one line, how many: no one duration is said across them (V8-8). */
	lines?: number;
	/** Of judging, where a judge is asked: how the replays judged lead to the judgments in (runs-cases-waves#D39). */
	sum?: SumLine[];
}

/** A line of a sum that adds up, printed as it is, in its order. */
export interface SumLine {
	/** `replays judged`, `new, by 10 judges`. */
	says: string;
	count: number;
	/** What it does to the lines above, none on the first: `is` is what they come to, `part` a share of that. */
	by?: "times" | "less" | "more" | "is" | "part";
}

/** A case as one wave added it: the replays asked of it before, and those it was brought to. */
export interface WaveCase {
	case: string;
	from: number;
	to: number;
	/** Picked by name before this version drew it. */
	picked?: true;
}

/** Where a version stands on a case: judged by the questions in force; run by the line at work; replayed, its judge to come;
 * with replays that never came in, its line at work no more; asked of it, no replay in; never tried (runs-cases-waves#D37); or of another comparison of it, which has its result. */
export type CaseStand =
	| "judged"
	| "in this wave"
	| "replayed"
	| "partly replayed"
	| "not judged"
	| "not tried"
	| "in another comparison";

/** Where a version stands on every case, by the place of each in the experiment's `everyCase`. */
export interface CasesCovered {
	stands?: CaseStand[];
	/** By the same places, the replays in of those asked of each; absent at rest. */
	replaysIn?: { in: number; of: number }[];
	/** The cases the line at work runs, by name (runs-cases-waves#D33); absent at rest. */
	inRound?: string[];
}

/** What a version's replays took so far, a case of it: the time some of them were out, whatever ran at once, and their cost. */
export interface PerCase {
	ms: number;
	/** Absent where no price was known. */
	dollars?: number;
}

export interface OverviewVersion extends CasesCovered {
	name: string;
	original: boolean;
	commit: string;
	/** Its last commit's subject. */
	why?: string;
	/** The comparison its result is read from, on the cases worked on: with the original, or the version `against` names. The
	 * last one judged, while a new wave is at work. */
	result?: number;
	/** The comparison its judges are at, or were left at, on the rubric changed since: opened, the version is read there; its
	 * `result` stands in the list until this one is judged. */
	judgedAnew?: number;
	/** The comparison of its last final check, against the original, from the moment its judges are asked, whatever it comes to;
	 * none while another is replayed, on a rubric changed since. */
	confirmation?: number;
	/** Its final check is replayed, or was, and no judge asked yet: no comparison to name, its cases can be read. */
	confirming?: CasesCovered;
	against?: string;
	/** Judged, and not by the questions in force: it can't be the best. */
	earlierQuestions?: true;
	/** The cases its result was judged on whose line was taken out of the file since, by name: counted nowhere. */
	judgedTakenOut?: string[];
	/** The original's alone: itself against itself, each question with its `spread`. */
	itself?: OverviewVerdict[];
	/** It is being replayed, or was, and no judge said anything of it yet: its cases can be read. */
	unjudged?: true;
	/** Stopped before it had a result: read as it was left, counted in nothing. */
	isStoppedEarly?: true;
	/** What `finish` last found of it. */
	decided?: Pick<Decision, "kind" | "reason">;
	progress?: VersionProgress;
	/** What stopped its last line; none while one is at work on it. */
	stopped?: VersionStop;
	/** Where it stands; the original too; absent while never replayed. */
	stage?: ExperimentStage;
	/** What each line that added cases or replays added, once there are several. */
	waves?: WaveCase[][];
	perCase?: PerCase;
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
		/** What confirming it came to, last. */
		decided?: Decision["kind"];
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

/** A case as the experiment's file lists it: an input to the graph, and the run that fills it. */
export interface ListedCase {
	/** Its name in the file. */
	case: string;
	/** What it should show, in the file's words; none for an experiment made before cases were named. */
	shows?: string;
	/** `<graph>/<run>`, the run it is an input of; none: no run yet. */
	run?: string;
	/** What the thread of its run opens with; none without a run. */
	opens?: string;
}

/** Recorded for an experiment whose cases wait for their run, and not named yet. */
export interface ThreadsUnnamed {
	count: number;
	/** How many of them have a run going. */
	running: number;
	/** The latest, in the order they began. */
	latest: {
		/** As much of its id as tells it from the others. */
		thread: string;
		/** What its first run was given, in a few words. */
		said: string;
		runs: number;
		/** One of its runs goes, or its last one waits for an answer. */
		is?: "running" | "interrupted";
		/** ISO: when its last run ended; none while it is either. */
		endedAt?: string;
	}[];
}

/** What goes on on an experiment at this moment (S40.2): the line at work, or the judges. */
export interface NowDoing {
	what: /** From the moment its line is typed until its first replay is sent: its copy, its install, its server's start. */
		| "getting ready"
		| "replaying"
		| "waiting on the rate limit"
		| "judging"
		/** Judge files are there and nobody asks for them, whether a line still waits for their answers or has ended. */
		| "waiting for a judge";
	/** The version, `v1`, or `v1, v2` where one line judges several; none before its line knows it. */
	on?: string;
	/** ISO: when this step began, not its line. */
	since: string;
	/** Replays in, or replays judged, of those asked. */
	done?: number;
	of?: number;
	/** Of replays in, those that were there before the last wave. */
	kept?: number;
	/** The line at work, as typed, and when. */
	line?: { typed: string; at: string };
	/** The replays not finished, each by its place among its case's: out now, the one sent once another is back, or in with
	 * a criterion still unanswered. */
	replays?: {
		on: string;
		case: string;
		replay: number;
		is: "running" | "next" | "to judge";
	}[];
}

/** What nobody but the person can give, before a first version (runs-cases-waves#D36): a budget, with what the original's
 * replays on these cases would cost where the price is known; or the yes to keep the app's calls whole. */
export type YourTurn =
	| { kind: "budget"; cases: number; dollars?: number; isSpent?: true }
	| { kind: "capture" };

/** The replays that were in before the last wave of a count by wave; none with one wave. */
export const keptBefore = (waves: StageTimes["waves"]): number =>
	(waves ?? []).slice(0, -1).reduce((sum, { done }) => sum + done, 0);

/**
 * What is waited for, of `done` in of `of` asked: `3 of 12 replays`, or, `kept` of them there before,
 * `0 of 6 new replays (36 kept)`. `tail` stands after what it counts.
 */
export function replayCountText(
	done: number,
	of: number,
	kept = 0,
	tail = "",
): string {
	const what = of - kept === 1 ? "replay" : "replays";
	return kept
		? `${done - kept} of ${of - kept} new ${what}${tail} (${kept} kept)`
		: `${done} of ${of} ${what}${tail}`;
}

/** How many replays a case an experiment asks of a version, unless `try --replays` says more. */
export const REPLAYS = 3;

/** An experiment with its versions and comparisons, every result on it. */
export interface OverviewExperiment extends ExperimentLine {
	/** Its versions stopped too early (`try --stop`), each under its number: in none of `versions`, nor in any count. */
	stoppedEarly?: OverviewVersion[];
	/** The project's folder in the checkout its file is in. */
	checkout?: string;
	/** The step it works on, and the one finally seen. */
	step: string;
	final?: string;
	/** The cases of its list its versions were asked to run on, of those with a run. */
	cases: number;
	recorded: number;
	/** Every case of its file's list, in the list's order, from `start` on: a place here is the same case for every version
	 * (runs-cases-waves#D37). */
	everyCase: ListedCase[];
	/** The threads of its graph recorded since it opened that no case names; none while there are none, and once every case
	 * has its run. */
	unnamed?: ThreadsUnnamed;
	spent: number;
	/** The questions in force. */
	questions: RubricCriterion[];
	/** The sets of questions that held before those, oldest first; none where the first still holds. */
	earlierRubrics?: HeldRubric[];
	/** In the order they joined, the original first. */
	versions: OverviewVersion[];
	/** The name the next version takes (`v1`): the original was judged, or its replays are in where no judge is asked, and no
	 * version joined yet; none once it ended. */
	nextToCome?: string;
	yourTurn?: YourTurn;
	/** Absent at rest. */
	now?: NowDoing;
	/** Newest first; a version compared with itself is none of them. */
	comparisons: OverviewComparison[];
	/** Pairs offered to the person to label, still without their labels. */
	toLabel?: number;
}

/**
 * What is said of an experiment not opened (page-apart#D5): the fields its list, the menu and the screen's own search read,
 * each the experiment's own.
 */
export type ExperimentListed = Pick<
	OverviewExperiment,
	| keyof ExperimentLine
	| "questions"
	| "recorded"
	| "everyCase"
	| "unnamed"
	| "now"
> & {
	/** Whose a comparison is, when an address names one alone; and the version it is read on. */
	comparisons: Pick<OverviewComparison, "n" | "b">[];
	/** Where it opens: what tells the place of its newest version there is something to read of. `confirming` is empty: that
	 * its final check is replayed, not on which cases. */
	versions: Pick<
		OverviewVersion,
		| "name"
		| "original"
		| "judgedAnew"
		| "confirmation"
		| "confirming"
		| "result"
		| "unjudged"
		| "progress"
	>[];
};

/** A served graph's runs that can fill a case (store-capture §3a). */
export interface PoolGraph {
	graph: string;
	/** How many, each run counted. */
	kept: number;
	/** How many came from the app (`gbench record <app command>`), how many through a graph server, how many from
	 * `run --seed`, when any (T83). */
	from: { app: number; server: number; seeded?: number };
	/** The served graph it ran inside, for one only ever invoked nested. */
	inside?: string;
	/** By tag key, each value with how many of them carry it; `{}` with no tags program (CLI decision 8). */
	tags: Record<string, Record<string, number>>;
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
 * An experiment `start <graph>` drafted, or whose file `start` refused, not started yet: its own line until `start` (store-capture §15).
 * `done`: 1 drafted, 2 its questions written, 3 a budget given, ready to start.
 */
export interface ExperimentSetup {
	/** The experiment file, as the agent types it: `experiments/intake.yaml`. */
	file: string;
	graph: string;
	/** Its `see:`, once written. */
	goal?: string;
	/** When `start` last read it. */
	at: string;
	done: 1 | 2 | 3;
	questions: { written: number; of: number };
}

/** `GET /api/experiments-listed`: newest first, each as its list draws it; one whole is `GET /api/experiments/:n`, an
 * `OverviewExperiment`, 404 when it is gone. */
export interface ExperimentsOverview {
	experiments: ExperimentListed[];
	/** Experiments drafted, not started; newest first. */
	setups?: ExperimentSetup[];
}

/** The index's `GET /api/experiments`: what each project's records say of its experiments and its budget, by its key. */
export type ProjectsExperiments = Record<
	string,
	{
		experiments: ExperimentLine[];
		budget?: { spent: number; aDay: number; extension: number };
		/** What its records could not say, and why: its experiments are then not none, nor is its cap (F8). */
		unreadable?: Partial<Record<"budget" | "experiments", string>>;
	}
>;

/** The query a project's page is opened with from the index while an experiment is under way (`?at=exp:3`): where it
 * lands when the link names no place of its own after its `#` (W-11). */
export const OPEN_AT_PARAM = "at";
