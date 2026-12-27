// A result in words and figures: its one word, its mark, its figure, its interval; and the days and times beside them.
import {
	type ComparisonState,
	type CriterionGrader,
	type CriterionVerdict,
	gradeChangeOf,
	gradedWordOf,
	gradeWords,
	type OverviewVerdict,
	type StandingWord,
	scoreSpanWordsOf,
	scoreWordOf,
	signedGrade,
	standingWordOf,
	valueReachOf,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { identifierOf } from "./criterion-name";

export type ResultTone = "ok" | "err" | "plain";

interface Result {
	word: string;
	mark: string;
	tone: ResultTone;
}

const NOT_READ: Result = { word: "not judged", mark: "·", tone: "plain" };

const RESULTS: Record<StandingWord, Result> = {
	better: { word: "better", mark: "▲", tone: "ok" },
	worse: { word: "worse", mark: "▼", tone: "err" },
	same: { word: "same", mark: "=", tone: "plain" },
	"can't tell": { word: "can't tell", mark: "~", tone: "plain" },
};

/** A result in one word and a mark, in colour once it is settled, the CLI's word (contracts' standingWordOf); one not judged
 * yet says so, however few its cases (runs-cases-waves#D43); one whose reader found nothing on a side
 * is not judged (runs-cases-waves#D11). */
export function resultOf(
	verdict: Pick<OverviewVerdict, "standing" | "guardrail" | "noVerdict">,
): Result {
	const { standing, noVerdict } = verdict;
	if (noVerdict) return NOT_READ;
	if (standing === "not judged yet")
		return { word: "judging", mark: "·", tone: "plain" };
	return RESULTS[standingWordOf(verdict)];
}

/** What a version came to over every criterion: which got better, which worse, and that in one word; a loss is never hidden
 * behind gains. None before a criterion is judged. */
export function overallOf(verdicts: readonly OverviewVerdict[]):
	| (Result & {
			better: OverviewVerdict[];
			worse: OverviewVerdict[];
			/** Its word up to the version it is against: `better than`. */
			against: string;
	  })
	| undefined {
	const judged = verdicts.filter(
		({ standing, noVerdict }) => standing !== "not judged yet" && !noVerdict,
	);
	if (!judged.length) return undefined;
	const of = (word: string) =>
		judged.filter((each) => resultOf(each).word === word);
	const [better, worse] = [of("better"), of("worse")];
	const told = { better, worse };
	if (better.length && worse.length)
		return {
			...told,
			word: "mixed",
			mark: "±",
			tone: "plain",
			against: "mixed against",
		};
	if (better.length)
		return { ...told, ...RESULTS.better, against: "better than" };
	if (worse.length) return { ...told, ...RESULTS.worse, against: "worse than" };
	return of("same").length === judged.length
		? { ...told, ...RESULTS.same, against: "same as" }
		: {
				...told,
				...RESULTS["can't tell"],
				against: "can't tell from",
			};
}

/** `12 cases`, `9 cases, counted as 2` where some are of one thread or have the same input (runs-cases-waves#D41). */
export const casesWordsOf = (cases: number, counted: number): string =>
	`${countOf(cases, "case")}${counted === cases ? "" : `, counted as ${counted}`}`;

/** Whether its figures are of a rubric changed since: they stay until the new one is judged. */
export const isOnEarlierRubric = (
	comparison: Pick<ComparisonState, "rubric" | "rubricNow"> | undefined,
): boolean =>
	comparison !== undefined && comparison.rubric < comparison.rubricNow;

/** `+48`, `−10`, `0`; "" before it is judged (V6-2: the contracts' score words, as show and compare say them). */
export function figureOf(verdict: OverviewVerdict): string {
	const interval = verdict.winRate ?? verdict.difference;
	return interval ? scoreWordOf(verdict, interval.value) : "";
}

/** `−10 to +100`; "" before it is judged; on one case, the whole scale. */
export function intervalWordsOf(verdict: OverviewVerdict): string {
	const interval = verdict.winRate ?? verdict.difference;
	return interval ? scoreSpanWordsOf(verdict, interval) : "";
}

/** What a score comes from, in one sentence: `v2 better in 74 % of replays, the same counted half.`, `Passed: 75 % in original, 90 % in v2.` */
export function scoreToldOf(
	{
		winRate,
		grader,
		sides,
	}: Pick<CriterionVerdict, "winRate" | "grader" | "sides">,
	a: string,
	b: string,
): string {
	const share = (value: number) => `${Math.round(value * 100)} %`;
	if (winRate)
		return `${b} better in ${share(winRate.value)} of replays, the same counted half.`;
	if (!sides) return "";
	const SIDES: Record<CriterionGrader, string> = {
		pairwise: "",
		programmatic: `Passed: ${share(sides.a)} in ${a}, ${share(sides.b)} in ${b}.`,
		"yes or no": `Yes: ${share(sides.a)} in ${a}, ${share(sides.b)} in ${b}.`,
		single: `Graded ${gradeWords(sides.a)} of 5 in ${a}, ${gradeWords(sides.b)} in ${b}.`,
	};
	return SIDES[grader];
}

interface Grades {
	a: string;
	b: string;
	/** `+0.60`, `−0.10`, `0.00`. */
	change: string;
	/** `clearly better`; the result's own word where nothing is settled. */
	word: string;
	/** `3.80 to 4.30`: where more cases would likely put the version's grade. */
	interval: string;
	/** On the scale from 1 to 5, 0 to 100. */
	places: {
		a: number;
		b: number;
		low: number;
		high: number;
		/** The noise band, about the first one's grade; none before it is read. */
		chance?: { low: number; high: number };
	};
}

/** `−0.30 to +0.25`. */
export const gradeSpanWordsOf = (span: { low: number; high: number }): string =>
	[span.low, span.high].map(signedGrade).join(" to ");

/** Both versions' grades as the results show them; none for a question that grades nothing, or before a result. */
export function gradesOf(verdict: OverviewVerdict): Grades | undefined {
	const { grader, sides, difference, noVerdict, spread } = verdict;
	if (grader !== "single" || !sides || !difference || noVerdict)
		return undefined;
	const held = (grade: number) => Math.max(1, Math.min(5, grade));
	const placeOf = (grade: number) => (held(grade) - 1) * 25;
	const [low, high] = [difference.low, difference.high].map((each) =>
		held(sides.a + each),
	) as [number, number];
	return {
		a: gradeWords(sides.a),
		b: gradeWords(sides.b),
		change: signedGrade(gradeChangeOf(sides)),
		word: gradedWordOf(sides, resultOf(verdict).word),
		interval: `${gradeWords(low)} to ${gradeWords(high)}`,
		places: {
			a: placeOf(sides.a),
			b: placeOf(sides.b),
			low: placeOf(low),
			high: placeOf(high),
			...(spread
				? {
						chance: {
							low: placeOf(sides.a + spread.low),
							high: placeOf(sides.a + spread.high),
						},
					}
				: {}),
		},
	};
}

/** The standing as it is told in words. */
export function standingTold(
	verdict: Parameters<typeof standingWordOf>[0],
): string {
	const word = standingWordOf(verdict);
	return word === "same" && verdict.standing !== "tied"
		? word
		: verdict.standing;
}

/** A question read otherwise against another version it was judged beside: `Against v3: worse.`; none
 * when both read alike. */
export const besideWordsOf = (
	here: string,
	there: string,
	beside: string,
): string | undefined =>
	here === there || here === "judging" || there === "judging"
		? undefined
		: `Against ${beside}: ${there}.`;

/** A mark's tooltip: `kind: can't tell. Score 47 %, confidence interval 34 to 60 %.`;
 * with no verdict, why. */
export function toldOf(verdict: OverviewVerdict): string {
	const named = `${identifierOf(verdict.reading)}: ${resultOf(verdict).word}`;
	if (verdict.noVerdict) return `${named}. ${verdict.noVerdict}`;
	const grades = gradesOf(verdict);
	if (grades)
		return `${identifierOf(verdict.reading)}: ${grades.a} → ${grades.b} of 5, ${grades.word}. Confidence interval ${grades.interval}.`;
	const interval = intervalWordsOf(verdict);
	return `${named}.${figureOf(verdict) ? ` Score ${figureOf(verdict)}${interval && `, confidence interval ${interval}`}.` : ""}`;
}

const STANDING_TOLD: Record<string, string> = {
	better: "Better, beyond what chance would give.",
	worse: "Worse, beyond what chance would give.",
	same: "Same: no replay went better or worse, or the interval stays near no change.",
	"no clear difference": "Can't tell: no more than chance would give.",
	"nothing to read": "Nothing to read on any case.",
	tied: "The outputs were identical on every replay.",
	"not judged yet": "Not judged yet.",
};

/** What a result means, in one sentence. */
export const standingSentenceOf = (
	verdict: Parameters<typeof standingWordOf>[0],
): string => STANDING_TOLD[standingTold(verdict)] ?? standingTold(verdict);

type Scaled = Pick<OverviewVerdict, "winRate" | "difference" | "grader">;

const within = (share: number) => Math.max(0, Math.min(100, share * 100));

/** Where a case's difference stands on the question's scale, 0 to 100, none of it at 50. */
export const placeOn = ({ winRate, grader }: Scaled, delta: number): number =>
	within((delta / (winRate ? 1 : valueReachOf(grader)) + 1) / 2);

/** Where the score and its interval stand on that scale; none before it is judged. */
export function placesOf(
	verdict: Scaled,
): { value: number; low: number; high: number } | undefined {
	const { winRate, difference } = verdict;
	const interval = winRate ?? difference;
	if (!interval) return undefined;
	const place = (value: number) =>
		winRate ? within(value) : placeOn(verdict, value);
	return {
		value: place(interval.value),
		low: place(interval.low),
		high: place(interval.high),
	};
}

/** Where the original's own spread against itself stands on that scale; none before it is read. */
export function spreadPlacesOf(
	verdict: Scaled & Pick<CriterionVerdict, "spread">,
): { low: number; high: number } | undefined {
	const { grader, spread } = verdict;
	if (!spread) return undefined;
	// a win rate's, before any answer of its own is in too
	const place = (value: number) =>
		grader === "pairwise" ? within(value) : placeOn(verdict, value);
	return { low: place(spread.low), high: place(spread.high) };
}

/** `17 Dec`. */
export const dayOf = (at: string): string =>
	new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** `19 Dec, 20:18`. */
export const dayTimeOf = (at: string): string =>
	`${dayOf(at)}, ${new Date(at).toLocaleTimeString("en-GB", {
		hour: "2-digit",
		minute: "2-digit",
	})}`;

/** `18:52`, or with its day once that is over. */
export const sinceOf = (at: string, now: number): string =>
	dayOf(at) === dayOf(new Date(now).toISOString())
		? dayTimeOf(at).replace(/^.*, /, "")
		: dayTimeOf(at);

/** `now`, `12 min`, `3 h`, `yesterday`, then the day. */
export function lastWordsOf(at: string, now: number): string {
	const minutes = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes} min`;
	if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
	if (minutes < 48 * 60) return "yesterday";
	return dayOf(at);
}
