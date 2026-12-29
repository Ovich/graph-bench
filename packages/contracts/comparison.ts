// A comparison as `show compare:<n> --json` and the page read it (node-replay §3 compare): two versions of an experiment
// judged on the same cases, criterion by criterion, with no overall winner.
import type { Way } from "./comparison-detail";
import { type CriterionGrader, scoreOf } from "./rubric";

/** A mean over the cases and its 95 % interval, never zero-width; the whole scale on one case. */
export interface CaseInterval {
	value: number;
	low: number;
	high: number;
	/** The cases differed less than one of them gone the other way would make: as narrow as so few of them can be. */
	isNarrowest?: true;
}

/** The usual confidence of a verdict's interval. */
export const CONFIDENCE = 0.95;

/** `12 cases`, or `9 cases from 2 threads` when a thread, or one input, gives several: a verdict counts the threads. */
export const casesText = (cases: number, counted: number): string =>
	`${cases} ${cases === 1 ? "case" : "cases"}${counted === cases ? "" : ` from ${counted} thread${counted === 1 ? "" : "s"}`}`;

/** `+16`, `−4` in the one score unit; a small change never written as none, `+0.4`; float noise and −0 read `0`. */
function signedScore(score: number): string {
	const shown = Math.round(score) || Math.round(score * 10) / 10 || 0;
	return shown > 0 ? `+${shown}` : String(shown).replace(/^-/, "−");
}

/** What a score is read from: its grader; judges who pick between two give a win rate, answered yet or not. */
interface Scored {
	grader: CriterionGrader;
}

/** V6-2: one value of a verdict's interval in the one score unit (`+48`, `−10`), `?` for an end not read. */
export const scoreWordOf = ({ grader }: Scored, value: number): string =>
	Number.isFinite(value)
		? signedScore(scoreOf(grader, grader === "pairwise", value))
		: "?";

/** V6-2: two ends in the one score unit, `−43 to +43`: an interval, or the original's spread against itself. */
export const scoreSpanWordsOf = (
	verdict: Scored,
	{ low, high }: { low: number; high: number },
): string => `${scoreWordOf(verdict, low)} to ${scoreWordOf(verdict, high)}`;

/** V6-2: the original's spread against itself, as show and the page say it: `the original against itself −43 to +43`; none
 * before it is read. */
export const spreadWordsOf = (
	verdict: Scored & { spread?: { low: number; high: number } },
): string | undefined =>
	verdict.spread &&
	`the original against itself ${scoreSpanWordsOf(verdict, verdict.spread)}`;

/** V6-2: a result's score and interval as show and compare say them, `score +48, interval +20 to +70`; none before it
 * is read. */
export function scoreRangeWordsOf(
	verdict: Scored & Pick<CriterionVerdict, "winRate" | "difference">,
): string | undefined {
	const interval = verdict.winRate ?? verdict.difference;
	return (
		interval &&
		`score ${scoreWordOf(verdict, interval.value)}, interval ${scoreSpanWordsOf(verdict, interval)}`
	);
}

/** C3-2-13, SH-7: a verdict whose version gave the outputs of what it is judged against, `the original` or `v2`. */
export const identicalOutputsWordsOf = (
	{ count, of }: { count: number; of: number },
	against: string,
): string =>
	`the version's outputs are identical to ${against}'s on ${count} of ${of} cases: the change did not reach the output`;

/** Replays, each beside the one it is paired with, by which way they went; one with no answer yet is in none. */
export type ReplaysWent = Record<Way, number>;

/** How many replays a question's result counts, as its row says it: `24 replays`; `2 of 6 replays` while, or where, not all
 * those asked of it are answered (runs-cases-waves#D38). */
export function replaysCountedWords({
	went,
	replaysAsked,
}: Pick<CriterionVerdict, "went" | "replaysAsked">): string {
	const count = went ? went.better + went.same + went.worse : 0;
	const all = replaysAsked ?? count;
	return `${replaysAsked === undefined ? "" : `${count} of `}${all} ${all === 1 ? "replay" : "replays"}`;
}

/** `worse 6 · same 7 · better 11 · 24 replays`: the sum is every replay judged on the question; none before the first. */
export const replaysWentWords = (
	verdict: Pick<CriterionVerdict, "went" | "replaysAsked">,
): string | undefined =>
	verdict.went &&
	`worse ${verdict.went.worse} · same ${verdict.went.same} · better ${verdict.went.better} · ${replaysCountedWords(verdict)}`;

/** How the second version stands against the first on one criterion, by its interval alone, on any number of cases (runs-cases-waves#D43). */
export type CriterionStanding =
	| "better"
	| "worse"
	| "no clear difference"
	/** Every answer is in and none of a case counts. */
	| "nothing to read"
	| "not judged yet"
	/** NEW-19: every pair identical, tied without a judge. */
	| "tied";

/** A verdict in one word, as the CLI, the report and the page say it. */
export type StandingWord = "better" | "worse" | "same" | "can't tell";

/** T51: how near no change, either way in the score unit, an interval must lie to read "same". */
export const SAME_BAND = 10;

/** The interval's two ends within ±SAME_BAND of no change. */
export function isNearNone({
	grader,
	winRate,
	difference,
}: {
	grader?: CriterionGrader;
	winRate?: CaseInterval;
	difference?: CaseInterval;
}): boolean {
	const interval = winRate ?? difference;
	return Boolean(
		grader &&
			interval &&
			[interval.low, interval.high].every(
				(end) => Math.abs(scoreOf(grader, Boolean(winRate), end)) <= SAME_BAND,
			),
	);
}

/** Replays were judged, and none went better or worse. */
const isEverySame = (went: ReplaysWent | undefined): boolean =>
	went !== undefined && went.same > 0 && !went.better && !went.worse;

/**
 * The word for a question's verdict, from its interval alone: the original's spread changes none (runs-cases-waves#D15).
 * One that must not get worse reads by the same rule. One not judged yet, or with nothing to read, can't tell. Same where no
 * replay went better or worse, or on an interval near no change (T51).
 */
export function standingWordOf(
	verdict: {
		standing: CriterionStanding;
		went?: ReplaysWent;
		/** That it must not get worse changes nothing here. */
		guardrail?: true;
	} & Parameters<typeof isNearNone>[0],
): StandingWord {
	const { standing, went } = verdict;
	if (standing === "tied") return "same";
	if (standing === "worse" || standing === "better") return standing;
	if (standing !== "no clear difference") return "can't tell";
	return isEverySame(went) || isNearNone(verdict) ? "same" : "can't tell";
}

/** A case of it counts, or every answer is in: before that it has no result, no score and no interval; then, what is in's. */
export const hasResult = ({
	answered,
	deltas,
	standing,
}: Pick<CriterionVerdict, "answered" | "deltas" | "standing">): boolean =>
	standing !== "not judged yet" &&
	(deltas.length > 0 || answered.count >= answered.of);

/** V6-1: a question no judgment has reached yet, as show, the experiment's version line and the page say it: no verdict word. */
export const NOT_JUDGED = "not judged";

/** A question's word: its verdict's, or `not judged` while not judged yet. */
export type QuestionWord = StandingWord | typeof NOT_JUDGED;

export const questionWordOf = (
	verdict: Parameters<typeof standingWordOf>[0],
): QuestionWord =>
	verdict.standing === "not judged yet" ? NOT_JUDGED : standingWordOf(verdict);

/** Cases missing for a version (`v2`) or on a criterion, or short of samples, of those there are. */
export interface MissingCases {
	who: string;
	cases: string[];
	short: string[];
	of: number;
	why?: string;
}

/** `3 of 9 cases not tried, 1 short of replays`; `2 of 9 cases not tried, neither side usable`. */
const missingWords = ({
	cases,
	short,
	of,
	why,
}: Omit<MissingCases, "who">): string =>
	[
		cases.length && `${cases.length} of ${of} cases not tried`,
		short.length &&
			`${short.length}${cases.length ? "" : ` of ${of} cases`} short of replays`,
		why && "neither side usable",
	]
		.filter(Boolean)
		.join(", ");

/** `v2: 3 of 9 cases not tried`. */
export const missingText = ({ who, ...each }: MissingCases): string =>
	`${who}: ${missingWords(each)}`;

/** `2 judged cases taken out of the list: third-late-parcel, gift-wrap`: the CLI's words and the page's. */
export const judgedTakenOutWords = (names: readonly string[]): string =>
	`${names.length} judged case${names.length === 1 ? "" : "s"} taken out of the list: ${names.join(", ")}`;

/** A case whose check passed more often before than now: `3/3` of its samples, then `0/3`. */
export interface FailsNow {
	case: string;
	before: string;
	now: string;
}

/** A self-check's measure on one criterion; an unmeasured criterion is never failed. */
export interface SelfCheckMeasure {
	measure: "position consistency" | "test-retest";
	/** Pairs picked the same both ways round, or replies graded within one point twice. */
	agreement?: {
		count: number;
		of: number;
		/** Grades, where a point apart agrees: how many are the very same. */
		same?: number;
		/** Pairs, where a tie against a choice is no agreement: how many were picked the opposite way. */
		opposite?: number;
	};
	state: "holds" | "fails" | "unmeasured";
}

/** One question's verdict, read on some of the samples' nodes. */
export interface CriterionVerdict {
	/** The question's name. */
	reading: string;
	grader: CriterionGrader;
	nodes: string[];
	/** Judged items answered, of those given. */
	answered: { count: number; of: number };
	/** What the verdict counts: the threads its cases come from, of those with an answer on both sides. */
	n: number;
	/** Those cases, more than `n` where several are of one conversation. */
	cases: number;
	/** Of those counted, how many went up and how many down on it. */
	moved: { up: number; down: number };
	/** A check's: every case that passed before and fails now, at least in part. */
	failsNow?: FailsNow[];
	/** NEW-19: every pair's two outputs identical, settled tied without a judge: how many pairs. */
	identical?: number;
	/** C3-2-13: the cases where every output of the version is identical to the original's, of the cases compared; none
	 * where no case is. */
	identicalCases?: { count: number; of: number };
	/** Pairwise: the second version's win rate over the cases, its interval from how far they differ. */
	winRate?: CaseInterval;
	/** Single: grade points, second minus first; programmatic: pass rate, second minus first; a t interval, variance floored. */
	difference?: CaseInterval;
	/** Each side's mean grade (single) or pass rate (programmatic). */
	sides?: { a: number; b: number };
	standing: CriterionStanding;
	/** It must not get worse; it reads by the rule of any other. */
	guardrail?: true;
	selfCheck?: SelfCheckMeasure;
	/** Per case, the second version minus the first, lowest first (win share −1 to 1, grade points, or pass rate). */
	deltas: { case: string; delta: number }[];
	/** Every replay judged on it, each by its own way, whatever its case came to (runs-cases-waves#D38); none before the first,
	 * nor on a version against itself. */
	went?: ReplaysWent;
	/** The cases better, and those worse, in every replay asked of them, and how many those are; none where no case is. */
	inEachReplay?: Record<"better" | "worse", { case: string; of: number }[]>;
	/** How many it is asked on, where not all of them are answered on it. */
	replaysAsked?: number;
	/** Why there is no verdict: its reader or its check found nothing in any output of one side (runs-cases-waves#D11). */
	noVerdict?: string;
	/** On the original against itself, a yes or no question: how many of its replays judged are a yes. */
	yes?: { count: number; of: number };
	/**
	 * T14: how far the original against itself moves on it by chance, in `winRate`'s or `difference`'s unit, at the width of
	 * as many replays as this result has; drawn, it decides nothing. None on one case.
	 */
	spread?: { low: number; high: number };
}

/** A judge's file: what it holds and how far its answers are in. */
export interface JudgeFileState {
	path: string;
	answers: string;
	reading: string;
	items: number;
	answered: number;
}

/**
 * T49: `3 answers read partly: …`, and per question the items never read whole, with the `read:` that would let its
 * judges read less.
 */
export function partlyReadTexts({
	handedSmaller,
	unreadWhole = [],
}: Pick<ComparisonState, "handedSmaller" | "unreadWhole">): string[] {
	return [
		...(handedSmaller
			? [
					`${handedSmaller} ${handedSmaller === 1 ? "answer" : "answers"} read partly: handed out again smaller; only whole reads are counted`,
				]
			: []),
		...[...Map.groupBy(unreadWhole, (each) => each.reading)].map(
			([reading, held]) =>
				`${held.length} ${held.length === 1 ? "item" : "items"} couldn't be read whole: not counted (${reading}: ${[...new Set(held.map((each) => each.case))].join(", ")}); name a read: for "${reading}" that gives its judges less`,
		),
	];
}

export interface ComparisonState {
	n: number;
	/** `compare:<n>`. */
	address: string;
	experiment: number;
	a: string;
	b: string;
	/** A version against itself: the judges' own consistency. */
	selfCheck: boolean;
	at: string;
	pairs: number;
	/** The cases counted, and the threads those come from. */
	cases: number;
	threads: number;
	/** Those of them picked by name. */
	picked?: string[];
	/** The cases judged in it whose line was taken out of the experiment's file since, by name: counted nowhere. What is
	 * left was then chosen after the verdict, and `byChance` is absent. */
	judgedTakenOut?: string[];
	files: JudgeFileState[];
	verdicts: CriterionVerdict[];
	/** The number of the rubric that judged it, and of the one in force: never read again under another. */
	rubric: number;
	rubricNow: number;
	/** The confidence its intervals are at: 0.95, or stricter on a later look or judging. */
	confidence: number;
	/** Which judging of the same samples by the same rubric, from the second on: each is read stricter. */
	judging?: number;
	/** The versions tried when it was drawn, the original aside, and those tried since: an earlier verdict is never read again. */
	tried: number;
	/** How often one of them, no better, reads better on a criterion by chance: `1 in 13`; none where it confirms, nor where
	 * judged cases were taken out. */
	byChance?: string;
	triedSince?: number;
	/** Where it confirms: which look at its cases this was, and the other experiments that had looked. */
	look?: number;
	lookedIn?: number[];
	/** Against the original: the same version against the one it was made from, once compared. */
	beside?: { version: string; n: number; verdicts: CriterionVerdict[] };
	/** Cases the verdicts lack: by version, not replayed whole; by criterion, neither side usable, `why`. */
	missing?: MissingCases[];
	/** A version's samples that failed, of those compared, and each reason: they count as the worst there is. */
	failures?: { version: string; failed: number; of: number; why: string[] }[];
	/** Answers a judge gave without reading its file whole: not counted, their items handed out again smaller (T49). */
	handedSmaller?: number;
	/** Items still read partly after every smaller hand-out: never counted, by question and case (T49). */
	unreadWhole?: { reading: string; case: string }[];
	leftOut: { sample: string; reading: string; why: string }[];
	checksFailed: string[];
}

/** From this gap between two mean grades of 1 to 5 on, a version is clearly better or worse; under it, slightly. */
const CLEARLY_FROM = 0.5;

interface Sides {
	a: number;
	b: number;
}

/** To the nearest 0.05 of a grade, a half away from none; never cut down. */
const toGradeStep = (grade: number): number =>
	(Math.sign(grade) * Math.round(Math.abs(grade) * 20 + 1e-9)) / 20;

/** `3.35`: a mean grade as it is read. */
export const gradeWords = (grade: number): string =>
	toGradeStep(grade).toFixed(2);

/** How far one mean grade is from another: their own difference, never that of the two as they are read. */
export const gradeChangeOf = ({ a, b }: Sides): number => toGradeStep(b - a);

/** `+0.20`, `−0.35`, `0.00`: a change between grades, on their scale from 1 to 5. */
export const signedGrade = (change: number): string => {
	const step = toGradeStep(change);
	return `${step > 0 ? "+" : step < 0 ? "−" : ""}${Math.abs(step).toFixed(2)}`;
};

/** A case's difference in the unit its criterion's result is read in: `+17`, −100 to +100; of a graded one, `+0.35` grades. */
export const caseDeltaWordsOf = (
	grader: CriterionGrader,
	delta: number,
): string =>
	grader === "single"
		? signedGrade(delta)
		: scoreWordOf({ grader }, grader === "pairwise" ? (delta + 1) / 2 : delta);

/** `clearly better`, `slightly worse`: by how far apart the grades are, once `word` says the result is settled. */
export const gradedWordOf = (sides: Sides, word: string): string =>
	word === "better" || word === "worse"
		? `${Math.abs(gradeChangeOf(sides)) >= CLEARLY_FROM ? "clearly" : "slightly"} ${word}`
		: word;

/** `2.30 → 3.10 of 5, clearly better`: how good each version is by its own grades, and how far apart they are, once settled. */
export function gradesTextOf(sides: Sides, word: string): string {
	const said = gradedWordOf(sides, word);
	return `${gradeWords(sides.a)} → ${gradeWords(sides.b)} of 5${said === word ? "" : `, ${said}`}`;
}
