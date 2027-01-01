// What the page reads of a comparison, a pair of it, a sample and a version's code (node-replay T11): read-only, every
// figure worked out on the instance from the records, never a reader or a judge run on a page read (AGENTS.md rule 0f).
import type { JudgeStanding } from "./calibration";
import type { ComparisonState } from "./comparison";
import type { ExperimentState } from "./experiment";
import type { CriterionGrader } from "./rubric";
import type { StoreView } from "./store";

/** A version as the detail names it: its code at a commit, and its files against the experiment's original. */
export interface ComparedVersion {
	name: string;
	ref: string;
	commit: string;
	why?: string;
	original: boolean;
	changes: { path: string; added: number; removed: number }[];
}

/** One pair's answers on one reading, summed over its judges: what the cases list shows per criterion. */
export interface PairReadingSummary {
	reading: string;
	grader: CriterionGrader;
	/** Single: each side's mean grade; programmatic: each side's pass (1) or fail (0). */
	a?: number;
	b?: number;
	/** Pairwise: the second version's share of the picks, 0 to 1 (½ a tie). */
	bShare?: number;
	/** Pairwise: the pair's two judgments disagreed (each order the replies were shown in is one). */
	ordersDisagree?: true;
	/** Pairwise, asked both ways round: the second version's share of the picks with it shown first, and shown second (T146). */
	orders?: { bFirst: number; bSecond: number };
	/** An answer on it is still to come; what is in of it says nothing yet, and is left out. */
	pending?: true;
}

/** Which way the second version went on a pair, by its answers summed; none before both sides have one. */
export function pairWentOf({
	bShare,
	a,
	b,
}: Pick<PairReadingSummary, "a" | "b" | "bShare">): Way | undefined {
	if (bShare === undefined && (a === undefined || b === undefined))
		return undefined;
	const ahead = bShare === undefined ? Number(b) - Number(a) : bShare - 0.5;
	return ahead > 0 ? "better" : ahead < 0 ? "worse" : "same";
}

/** A judge's answer by its share of the picks: the second version better, the first, or the two the same. */
const pickedOf = (bShare: number, a: string, b: string) =>
	bShare > 0.5 ? `${b} better` : bShare < 0.5 ? `${a} better` : "same";

/** T146: the two answers where a pair's judges disagree, the first version's, then the second's, then the same, whichever
 * order said which (the person: that is not important); none where they agreed or it was judged once. Without each order's
 * share, read from the pair's: an even share is one better each, any other one side better and the same. */
export function disagreedPicksOf(
	{
		bShare,
		ordersDisagree,
		orders,
	}: Pick<PairReadingSummary, "bShare" | "ordersDisagree" | "orders">,
	a: string,
	b: string,
): [string, string] | undefined {
	if (!ordersDisagree) return undefined;
	const picks = orders
		? [pickedOf(orders.bFirst, a, b), pickedOf(orders.bSecond, a, b)]
		: bShare === undefined
			? []
			: bShare === 0.5
				? [`${a} better`, `${b} better`]
				: [pickedOf(bShare, a, b), "same"];
	const [one, other] = [`${a} better`, `${b} better`, "same"].filter((said) =>
		picks.includes(said),
	);
	return one && other ? [one, other] : undefined;
}

/** T146, the CLI's per pair and the page's split cell: `judges disagree: v2 better and same`. */
export function disagreedWordsOf(
	summary: Pick<PairReadingSummary, "bShare" | "ordersDisagree" | "orders">,
	a: string,
	b: string,
): string | undefined {
	const picks = disagreedPicksOf(summary, a, b);
	return picks && `judges disagree: ${picks.join(" and ")}`;
}

/** T146: on one question, the pairs whose two judgments disagreed, of those judged twice. */
export function disagreedCountOf(
	pairs: readonly PairRow[],
	reading: string,
): { disagreed: number; of: number } {
	const judgedTwice = pairs.flatMap(({ readings }) =>
		readings.filter((each) => each.reading === reading && each.orders),
	);
	return {
		disagreed: judgedTwice.filter((each) => each.ordersDisagree).length,
		of: judgedTwice.length,
	};
}

/** T146, beside a question's A/A line: `judges disagree on 2 of 12 comparisons`; nothing where none disagreed, or
 * none was judged twice. */
export function disagreedCountWords({
	disagreed,
	of,
}: {
	disagreed: number;
	of: number;
}): string | undefined {
	if (!disagreed) return undefined;
	return `judges disagree on ${disagreed} of ${of} comparisons`;
}

export interface PairRow {
	/** `p1`, the address part `compare:<n>/<pair>`. */
	id: string;
	case: string;
	/** A replay of it is still to come. */
	toReplay?: true;
	/** Not of the comparison read: a later one judged it, on questions changed since. It counts in nothing here. */
	onLaterRubric?: true;
	/** The original's own, by their place in the case, from 1: the two judged against each other, or one left over. */
	replays?: number[];
	/** Of those two, how far one is ahead of the other: in while the other is to come, judged while the other is not yet. */
	oneOfTwo?: "in" | "judged";
	readings: PairReadingSummary[];
}

/** Where a case was recorded, as somebody reads it. */
export interface CaseRecorded {
	/** Who or what its conversation is, where the project's case tags group it. */
	title?: string;
	/** What the conversation opens on: the person's first message. */
	opens: string;
	/** What was said where the case was taken. */
	said: string;
	/** Which turn of the conversation it is, from 1, of how many recorded; none outside a conversation. */
	turn?: number;
	turns?: number;
	/** ISO. */
	at: string;
}

/** A case over its pairs (research recs 1 and 2): how the second version did on it, and how much its own samples vary. */
export interface CaseSummary {
	case: string;
	/** Which way it went on the question the version is told by; absent until it has a result there. */
	goal?: Way;
	/** What a result counts it with: its thread or its recorded input, which other cases may share. */
	conversation?: string;
	pairs: number;
	/** Per reading, the paired difference on this case, second minus first, as `rates` gives it; once every pair has it. */
	deltas: { reading: string; delta: number }[];
	/** How far the case's own samples spread, 0 (all alike) to 1 (one end of the scale to the other), with the reading. */
	spread: { value: number; reading?: string };
	/** The spread reaches ½ (two grade points, a check passing and failing, picks one way and the other): too unsteady to trust one sample. */
	unstable: boolean;
	/** Picked by name: it counts as any other. */
	picked?: true;
	/** Absent once its record is gone. */
	recorded?: CaseRecorded;
}

/** A case of the experiment a version was not tried on. */
export interface UntriedCase extends Pick<CaseSummary, "case" | "recorded"> {
	/** What the original has on it; absent while it ran on none of it, and for the original itself. */
	original?: "judged" | "replayed";
}

/** Which way a conversation went on a question. */
export type Way = "better" | "same" | "worse";

/**
 * The cases behind each number of a question's result: what a verdict counts is the conversation, by the mean of its cases,
 * so the cases of one go together. A case with no answer on both sides is in none.
 */
export function casesByWay(
	cases: readonly Pick<CaseSummary, "case" | "conversation" | "deltas">[],
	reading: string,
): Record<Way, string[][]> {
	const went: Record<Way, string[][]> = { better: [], same: [], worse: [] };
	const read = cases.flatMap(({ case: name, conversation = name, deltas }) => {
		const found = deltas.find((each) => each.reading === reading);
		return found ? [{ name, conversation, delta: found.delta }] : [];
	});
	for (const held of Map.groupBy(read, (each) => each.conversation).values()) {
		const mean = held.reduce((sum, each) => sum + each.delta, 0) / held.length;
		went[mean > 0 ? "better" : mean < 0 ? "worse" : "same"].push(
			held.map((each) => each.name),
		);
	}
	return went;
}

/** What the original answered by itself on a question: how many of its replays a yes or a pass, or their mean grade; each
 * replay once, by its first answer. */
export type OwnAnswers =
	| { yes: number; of: number }
	| { mean: number; of: number };

/**
 * One version beside another, every case both were run on: `GET /api/comparisons/:n`, or, before any judge was asked,
 * `GET /api/experiments/:n/versions/:version`, the version beside the original as their replays come in: every case and
 * pair the comparison will have is there from the start, under the same ids.
 */
export interface ComparisonDetail {
	a: string;
	b: string;
	/** What the judges were asked and said; absent while the version is replayed and not judged. */
	comparison?: ComparisonState;
	/** Its final check's, replayed and no judge asked yet. */
	isConfirming?: true;
	experiment: ExperimentState;
	/** The two versions; absent when one is gone from the records. */
	versions: { a?: ComparedVersion; b?: ComparedVersion };
	/** The node its cases replay, and its graph; absent when the cases are gone. */
	node?: { name: string; graph: string };
	/** The model and effort its samples' calls were sent with, the most used; absent when no call says. */
	sentWith?: { model: string; effort?: string };
	pairs: PairRow[];
	/** Each case of the pairs, in the order they were recorded. */
	cases: CaseSummary[];
	/** The original against itself alone: what it answered on each question that doesn't compare two sides. */
	answers?: Record<string, OwnAnswers>;
	/** The experiment's other cases, in the order they were recorded: `b` was asked to run on none of them, and nothing here
	 * counts them (runs-cases-waves#D28). */
	untried?: UntriedCase[];
	/** The conversations those cases come from: what a result counts. */
	conversations: number;
	/** For each question that must not worsen and reads neither better nor worse: how many of those counted could be down. */
	couldHide?: Record<string, number>;
	/** On fewer than six cases, once its judges are done: what that means and what to do, in one sentence, as show says it
	 * (runs-cases-waves#D25). */
	fewCases?: string;
	/** Those of its questions asked as they were at the start, beside those in force: what confirms a version reads both. */
	firstAsked?: string[];
	/** Each LLM-graded criterion's judge against the person's labels, by criterion; none on a self-check. */
	judges?: Record<string, JudgeStanding>;
}

/** One model call of a sample, as the pair view and the run screen show it. */
export interface SampleCallView {
	node: string;
	label?: string;
	model?: string;
	/** From the captured request (node-replay#D15); absent when the request says none. */
	effort?: string;
	/** Dollars; null when the model has no price. */
	cost: number | null;
	cache: { read: number; write: number };
	input?: number;
	output?: number;
	/** The request as sent, for the per-call context diff. */
	request?: unknown;
}

/** A sample whole: a case replayed on a version, its nodes' outputs and every call. */
export interface SampleView {
	/** `exp:<n>/<case>/<version>/<k>`. */
	id: string;
	case: string;
	version: string;
	commit: string;
	/** `--through` a later node. */
	through?: string;
	/** Each node's output, with its start and time from the run's start when recorded. */
	nodes: { node: string; output: unknown; at?: number; ms?: number }[];
	calls: SampleCallView[];
	cost: number;
	cache: { read: number; write: number };
	ms: number;
	/** The error its replay ended on. */
	failed?: string;
	/** A whole graph's sample: its run's store against the case's seed (store-capture §5). */
	store?: StoreView;
	at: string;
}

/** One answer on a pair: a pick, a grade, a check's pass, or a settled tie. */
export interface PairJudgement {
	reading: string;
	grader: CriterionGrader;
	/** The side it is on; `both` for one output both versions gave; `pair` for a pick. */
	side: "a" | "b" | "both" | "pair";
	/** A pick: the first version's share (1, ½, 0); a grade: 1 to 5; a check: 1 pass, 0 fail. */
	value: number;
	why?: string;
	/** A pick: the side shown to the judge as reply A. */
	shownFirst?: "a" | "b";
	/** Two equal outputs: a tie no judge was asked. */
	settled?: true;
	/** Given by a failed sample, no judge asked. */
	failed?: true;
}

/** What a reader can say its text is; a type is a name here, its row in `apps/gbench/src/compare/read-forms.ts` (what a
 * judge reads of it) and its row in `apps/page/src/experiment/read-forms.tsx` (how the pair draws it). */
export type ReadForm = "markdown" | "json";

/** A sample's text as its judges read it on some readings (GUI-2): the reader's, else the default reader's. */
export interface ReadText {
	readings: string[];
	text: string;
	/** What its reader said it is; none: plain text. */
	form?: ReadForm;
}

/** A sample through the project's reader some questions name, or why the reader gives nothing of it. */
export type ReadableText =
	| ReadText
	| (Pick<ReadText, "readings"> & { leftOut: string });

/** One pair whole, both samples and every answer on it: `/pairs/:pair` under either of the two above. */
export interface PairDetail {
	id: string;
	case: string;
	/** The case's recorded input. */
	sources: unknown;
	a?: SampleView;
	b?: SampleView;
	/** Each side's texts as its judges read it, kept at the draw, and through the project's readers where no judge did (F19); absent before any judge was asked, where no question names a reader. */
	read?: { a: ReadableText[]; b: ReadableText[] };
	/** The project's reader that made the text of the case's own step; none: it is the step's output as it is. */
	reader?: string;
	/** The one that made the text of the later step the replays ran on to. */
	finalReader?: string;
	judgements: PairJudgement[];
}

/** `GET /api/experiments/:n/versions/:version/diff`: its code against the experiment's original, as `git diff` gives it, capped. */
export interface VersionDiff {
	files: { path: string; added: number; removed: number; hunks: string }[];
	/** The diff was longer than the page is sent. */
	cut?: true;
}

/** What A and B stood for in the order a judge of two was shown them, which it was never told: `A = original, B = v8`. */
export const lettersOf = (
	shownFirst: "a" | "b",
	a: string,
	b: string,
): string => (shownFirst === "a" ? `A = ${a}, B = ${b}` : `A = ${b}, B = ${a}`);

/** A judge's reason, quoted in its own words, never rewritten: with the versions' names in it, a blind judge would seem to know them. */
export const reasonWithLetters = (
	why: string,
	shownFirst: "a" | "b" | undefined,
	a: string,
	b: string,
): string => `${shownFirst ? `${lettersOf(shownFirst, a, b)}: ` : ""}"${why}"`;

/** A call with its place among those of its side. */
interface PlacedCall<Call> {
	call: Call;
	at: number;
}

export interface CallsOfStep<Call> {
	step: string;
	/** Its nth call on each side, beside each other; one that a side alone has stands without the other. */
	pairs: { a?: PlacedCall<Call>; b?: PlacedCall<Call> }[];
}

/** Two replays' calls beside each other: by step, in the order the steps ran, and by the nth call there (F44). */
export function callsByStep<Call extends { node: string }>(
	a: readonly Call[],
	b: readonly Call[],
): CallsOfStep<Call>[] {
	const placed = (calls: readonly Call[]) =>
		Map.groupBy(
			calls.map((call, at): PlacedCall<Call> => ({ call, at })),
			({ call }) => call.node,
		);
	const [before, after] = [placed(a), placed(b)];
	const steps = [...after.keys()];
	// one the first side alone has stands after the step it ran after
	let last = -1;
	for (const step of before.keys()) {
		if (!after.has(step)) steps.splice(last + 1, 0, step);
		last = steps.indexOf(step);
	}
	return steps.map((step) => {
		const [ofA = [], ofB = []] = [before.get(step), after.get(step)];
		return {
			step,
			pairs: Array.from(
				{ length: Math.max(ofA.length, ofB.length) },
				(_, nth) => ({
					...(ofA[nth] ? { a: ofA[nth] } : {}),
					...(ofB[nth] ? { b: ofB[nth] } : {}),
				}),
			),
		};
	});
}
