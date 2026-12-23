// A version's round in waves (sequential-testing §2–§5): wave 0 the quick look, waves 1…n the rest by conversations, an
// exact stop for futility after each; what the instance tells of it, and every word the CLI and the page say of it, once.
import { dollarsText } from "./amounts";
import {
	type CaseInterval,
	type StandingWord,
	signedScore,
	standingWordOf,
} from "./comparison";
import { deltaWords } from "./comparison-detail";
import { durationWords, type StageTimeLeft } from "./experiments-overview";
import { type CriterionGrader, scoreOf } from "./rubric";

export type WaveState =
	| "judged"
	| "judging"
	| "replaying"
	| "waiting"
	| "not replayed";

/** One wave of a round as the overview tells it: its conversations, cases, counts, state, tally and times. */
export interface WaveView {
	/** 0 the quick look, 1…n the waves of conversations. */
	wave: number;
	conversations: { key: string; tag?: string; label?: string }[];
	cases: string[];
	replays: { done: number; of: number };
	/** `kept`: answers carried from an earlier draw (T143), never asked again. */
	judgments: { done: number; of: number; kept?: number };
	state: WaveState;
	/** Among its fully judged conversations, those won on the main question; `words` by `waveTallyWordsOf`. */
	tally?: { won: number; of: number; words: string };
	/** The wave after which the round stopped. */
	decidedStop?: true;
	replayed?: { startedAt?: string; endedAt?: string };
	judged?: { startedAt?: string; endedAt?: string; left?: StageTimeLeft };
	/** Cumulative to its end: what the round cost and took so far. */
	soFar?: { dollars: number; replays: number; sinceRoundMs: number };
	/** The round (`roundOf`) it was replayed in. */
	round?: number;
	/** A wave not replayed: about how long it would take, at this round's measured rates; absent until known. */
	minutes?: number;
}

/** A version's round: its waves, its counts, its stop, and the outcome said of it. */
export interface RoundView {
	quick?: true;
	full?: true;
	continuedFull?: true;
	waves: WaveView[];
	replays: { done: number; of: number };
	judgments: { done: number; of: number };
	startedAt?: string;
	endedAt?: string;
	stopped?: {
		afterWave: number;
		why: "futility" | "guard";
		guard?: string;
		notReplayed: {
			conversations: number;
			cases: number;
			replays: number;
			judgments: number;
		};
	};
	/** After `--full`: the wave after which better was out of reach. */
	outOfReachAfter?: number;
	/** `steer` for a quick look, a partial or a stopped round; `verdict` for a complete round. */
	outcome: { kind: "steer" | "verdict"; word: string; final: boolean };
	/** The verb next; budget and record lines are `ask:` and `hint:` lines, never one of these. */
	next?: { kind: "try" | "finish" | "show"; line: string };
}

/** A version's main question (the first that is no guard), as the lists' chart column draws it. */
export interface MainResult {
	version: string;
	question: string;
	/** How the question is answered: what a difference is scaled by to −100…+100 (`scoreOf`). */
	grader?: CriterionGrader;
	winRate?: CaseInterval;
	difference?: CaseInterval;
	/** The noise band: the original against itself on it. */
	spread?: { low: number; high: number };
	n: number;
	needed: number;
	word: string;
}

const countOf = (count: number, unit: string): string =>
	`${count} ${unit}${count === 1 ? "" : "s"}`;

/** `quick look` for wave 0, `wave 1`, `wave 2 of 3`. */
export const waveNameOf = (wave: number, waves?: number): string =>
	wave === 0
		? "quick look"
		: `wave ${wave}${waves === undefined ? "" : ` of ${waves}`}`;

/** `waves 2–3`, or `wave 3` for one. */
export const waveSpanOf = (first: number, last: number): string =>
	first === last ? `wave ${first}` : `waves ${first}–${last}`;

/** `wave 1`, or `the quick look`: what a stop came after. */
const afterWaveOf = (wave: number): string =>
	wave === 0 ? "the quick look" : `wave ${wave}`;

/**
 * A wave's tally on the main question: `won 3 of 3 so far · not a verdict yet` while the round can go on; once it closed
 * (complete or stopped), `won 2 of 2` when every one was won, else `not won: 2 of 3 judged`.
 */
export function waveTallyWordsOf({
	won,
	of,
	roundOpen,
}: {
	won: number;
	of: number;
	roundOpen: boolean;
}): string {
	if (roundOpen) return `won ${won} of ${of} so far · not a verdict yet`;
	return won === of
		? `won ${won} of ${of}`
		: `not won: ${of - won} of ${of} judged`;
}

/** `v2 · wave 1 of 3 · won 3 of 3 so far · not a verdict yet`: said as each wave is judged. */
export const waveJudgedWordsOf = ({
	version,
	wave,
	waves,
	tally,
}: {
	version: string;
	wave: number;
	waves: number;
	tally: string;
}): string =>
	`${version} · ${wave === 0 ? waveNameOf(0) : waveNameOf(wave, waves)} · ${tally}`;

/** What stopped a round: better out of reach, or a guard certainly breached. */
export interface RoundStop {
	why: "futility" | "guard";
	guard?: string;
}

/**
 * The word for a question's verdict, a round's partial read included (sequential-testing §2.6, §2.8): one read on the
 * waves so far never says better or worse; under the bar's `least`, or once the round `stop`ped, it can't tell; else it is
 * not a verdict yet.
 */
export function roundStandingWordOf(
	verdict: Parameters<typeof standingWordOf>[0] & { partial?: true },
	stop?: RoundStop,
): StandingWord | "not a verdict" {
	if (!verdict.partial) return standingWordOf(verdict);
	return stop || verdict.standing === "too few cases"
		? "can't tell"
		: "not a verdict";
}

/**
 * The stop's line: `better out of reach after wave 1 (3 of 7 conversations): stopped for futility · not won: 2 of 3
 * judged`; a guard's `<guard> breached after wave 1 whatever the rest gives (…): stopped · …`.
 */
export function stopWordsOf({
	why,
	guard,
	afterWave,
	counted,
	worked,
	won,
}: RoundStop & {
	afterWave: number;
	/** The conversations whose pairs are all judged, of those worked on; `won` of them on the main question. */
	counted: number;
	worked: number;
	won: number;
}): string {
	const read = `after ${afterWaveOf(afterWave)}`;
	const reach = `(${counted} of ${worked} conversations)`;
	const tally = waveTallyWordsOf({ won, of: counted, roundOpen: false });
	return why === "guard"
		? `${guard} breached ${read} whatever the rest gives ${reach}: stopped · ${tally}`
		: `better out of reach ${read} ${reach}: stopped for futility · ${tally}`;
}

/** The stop's hint, its `hint:` aside: `stopped: better out of reach · commit a new idea, then gbench try`. */
export const stopHintOf = ({ why, guard }: RoundStop): string =>
	`stopped: ${why === "guard" ? `${guard} breached` : "better out of reach"} · commit a new idea, then gbench try`;

/** Before wave 0, nothing sent: `better out of reach: 7 conversations, a result needs 8`. */
export const outOfReachBeforeWordsOf = ({
	conversations,
	needed,
}: {
	conversations: number;
	needed: number;
}): string =>
	`better out of reach: ${countOf(conversations, "conversation")}, a result needs ${needed}`;

/**
 * The dry run's round (sequential-testing §3.2), from the plan's sizes of waves 1…n: `replays: a quick look (1 case a
 * conversation, once), then 3 waves of 2–3 conversations; a version that can't win stops after the wave that shows it
 * (--full: no early stop)`.
 */
export function roundPlanWordsOf(waveSizes: readonly number[]): string {
	const [fewest, most] = [Math.min(...waveSizes), Math.max(...waveSizes)];
	const sizes = fewest === most ? `${most}` : `${fewest}–${most}`;
	const waves = `${countOf(waveSizes.length, "wave")} of ${sizes} conversation${most === 1 ? "" : "s"}`;
	return `replays: a quick look (1 case a conversation, once), then ${waves}; a version that can't win stops after the wave that shows it (--full: no early stop)`;
}

/** What a replay is of: `1 conversation → several cases → 3 replays each`. */
export const replayUnitsWordsOf = (replays: number): string =>
	`1 conversation → several cases → ${countOf(replays, "replay")} each`;

/** What a part of a round sends: its replays, their judgments, about what they cost. */
interface RoundPartSends {
	replays: number;
	judgments: number;
	dollars: number;
}

/** `quick look 7 replays · 56 judgments · ~$0.02; waves up to 56 replays · 448 judgments · ~$0.12`. */
export function roundSendsWordsOf({
	quickLook,
	waves,
}: {
	quickLook: RoundPartSends;
	waves: RoundPartSends;
}): string {
	const sends = ({ replays, judgments, dollars }: RoundPartSends) =>
		`${countOf(replays, "replay")} · ${countOf(judgments, "judgment")} · ~${dollarsText(dollars)}`;
	return `quick look ${sends(quickLook)}; waves up to ${sends(waves)}`;
}

/** The looks left at the conversations held back, `confirmations left: 2`; with none held back, what stands in. */
export const confirmationsLeftWordsOf = (left: number | undefined): string =>
	left === undefined
		? "none held back: new replays stand in"
		: `confirmations left: ${left}`;

/** A case `show <version> --not-won` lists: `<case> · <label> · −0.5 · lost 2 of 3`, the label left out when it has none. */
export function notWonLineOf({
	case: name,
	label,
	delta,
	lost,
	of,
}: {
	case: string;
	label?: string;
	/** On the main question, the version minus the original. */
	delta: number;
	/** Its judged pairs the version lost on the main question, of them all. */
	lost: number;
	of: number;
}): string {
	return [
		name,
		...(label ? [label] : []),
		deltaWords(delta),
		`lost ${lost} of ${of}`,
	].join(" · ");
}

/** `show <version> --not-won` with no case to list. */
export const wonEveryCaseWordsOf = (version: string): string =>
	`${version} won every case judged`;

/** The dry run's and the first `try` line's: `better can't be reached with 7 conversations at this bar`. */
export const unreachableAtBarWordsOf = (conversations: number): string =>
	`better can't be reached with ${countOf(conversations, "conversation")} at this bar`;

/** The `~ better out of reach` chip's tip, and the judging stage's. */
export function outOfReachTipOf({
	version,
	afterWave,
	left,
}: {
	version: string;
	afterWave: number;
	/** The conversations not replayed. */
	left: number;
}): { tip: string; stageTip: string } {
	const rest = `${countOf(left, "conversation")} left`;
	return {
		tip: `${version} can't beat the original any more: even if the ${rest} all went ${version}'s way, the interval's low end would stay at or under 0.`,
		stageTip: `After ${afterWaveOf(afterWave)}, no completion of the ${rest} could make ${version} read better.`,
	};
}

/** The quick look's answer, its activity line and its chip. */
export function quickLookWordsOf({
	version,
	replays,
	judgments,
	won,
	of,
}: {
	version: string;
	replays: number;
	judgments: number;
	won: number;
	of: number;
}): { answer: string; activity: string; chip: string } {
	const tally = `won ${won} of ${of} so far · not a verdict`;
	const sent = countOf(replays, "replay");
	return {
		answer: `${version} · quick look · ${sent} · ${countOf(judgments, "judgment")} · ${tally}`,
		activity: `${version}: quick look · ${sent} · ${tally}`,
		chip: "quick look · not a verdict",
	};
}

/** The waves a round left: the `try` answer's `not replayed:` line and `show exp:N`'s, after a stop or a quick look. */
export function notReplayedWordsOf({
	version,
	first,
	last,
	conversations,
	replays,
	judgments,
	after,
}: {
	version: string;
	first: number;
	last: number;
	conversations: number;
	replays: number;
	judgments: number;
	after: "stop" | "quick look";
}): { answer: string; show: string } {
	const span = waveSpanOf(first, last);
	const held = countOf(conversations, "conversation");
	if (after === "quick look") {
		const later = "a later try continues from the quick look";
		return {
			answer: `not replayed: ${span} · ${countOf(replays, "replay")} · ${later}`,
			show: `${span} · ${held} · not replayed yet · ${later}`,
		};
	}
	const optional = `optional: gbench try ${version} --full`;
	return {
		answer: `not replayed: ${span} · ${held} · ${countOf(replays, "replay")} and ${countOf(judgments, "judgment")} not sent · ${optional}`,
		show: `${span} · ${held} · not replayed yet · a later round can add them, ${optional}`,
	};
}

/** The deciding wave's tag: `decided the stop`, `decided the stop · continued with --full`. */
export const decidedStopWordsOf = ({
	continuedFull,
}: {
	continuedFull?: true;
}): string =>
	`decided the stop${continuedFull ? " · continued with --full" : ""}`;

/** A `--full` round past the wave that put better out of reach. */
export const fullPastOutOfReachWordsOf = (afterWave: number): string =>
	`--full: no early stop; better was out of reach after ${afterWaveOf(afterWave)}`;

/** A complete round's line: `waves: quick look, 1–3 judged · 63 replays · 504 judgments`. */
export const roundWavesWordsOf = ({
	lastWave,
	replays,
	judgments,
}: {
	lastWave: number;
	replays: number;
	judgments: number;
}): string =>
	`waves: quick look, ${lastWave === 1 ? "1" : `1–${lastWave}`} judged · ${countOf(replays, "replay")} · ${countOf(judgments, "judgment")}`;

/** The one segment of a version judged whole before rounds came in waves. */
export const judgedBeforeWavesWordsOf = (): string => "judged before waves";

/** A guard breached on a complete round: the per-question words stay, and this line says what `finish` will do. */
export const guardVetoWordsOf = (guard: string): string =>
	`${guard} breached: finish will refuse; commit a fix, then gbench try`;

/** A partial read under the bar's `least`: no interval, these words, and the tip. */
export const tooFewJudgedWordsOf = ({
	judged,
	worked,
	needed,
}: {
	judged: number;
	worked: number;
	needed: number;
}): { words: string; tip: string } => ({
	words: `too few conversations · ${judged} of ${worked} judged`,
	tip: `a result needs ${needed}`,
});

/** The round's time at the links line's end: `started 13:41 · 35 min so far`, `judged 14:32 · 51 min`, `quick look 13:49 · 8 min`. */
export function roundTimeWordsOf(
	round: { startedAt: string; endedAt?: string; quick?: true },
	now: number,
	/** The side's own local clock to the minute: `13:41`. */
	clockOf: (iso: string) => string,
): string {
	const { startedAt, endedAt, quick } = round;
	if (!endedAt)
		return `started ${clockOf(startedAt)} · ${durationWords(now - Date.parse(startedAt))} so far`;
	const took = durationWords(Date.parse(endedAt) - Date.parse(startedAt));
	return `${quick ? "quick look" : "judged"} ${clockOf(endedAt)} · ${took}`;
}

/** Where spending stands against the cap: `near` from 80 %, `over` past it. */
export type BudgetState = "under" | "near" | "over" | "no cap";

/** At or past this share of the cap, the budget line says it is near. */
const NEAR_CAP_SHARE = 0.8;

/** The frame's budget line, wide and at 390 px: `$0.38 of $5.00`, `· near the cap`, `· over the cap`, `no cap set`. */
export function budgetLineWordsOf({
	spent,
	cap,
}: {
	spent: number;
	/** The cap in dollars; absent when none is set. */
	cap?: number;
}): { words: string; narrow: string; state: BudgetState } {
	const spentText = dollarsText(spent);
	if (cap === undefined)
		return {
			words: "no cap set",
			narrow: `${spentText} · no cap`,
			state: "no cap",
		};
	const of = `${spentText} of ${dollarsText(cap)}`;
	if (spent > cap)
		return {
			words: `${of} · over the cap`,
			narrow: `${spentText} · over cap`,
			state: "over",
		};
	// a $0 cap sends nothing paid, as gbench budget says where none is set: at the cap's tone, never "near" it
	if (cap === 0)
		return {
			words: `${of} · nothing paid is sent`,
			narrow: `${spentText} · nothing paid`,
			state: "near",
		};
	if (spent >= cap * NEAR_CAP_SHARE)
		return {
			words: `${of} · near the cap`,
			narrow: `${spentText} · near cap`,
			state: "near",
		};
	return { words: of, narrow: spentText, state: "under" };
}

/** The input characters a fallback case label quotes. */
const LABEL_INPUT_CHARS = 40;

/** A case's label with no description: `hotel · turn 3 · "<its input's first 40 characters>…"`, `turn 3 · "…"` untagged. */
export function caseLabelFallbackOf({
	tag,
	turn,
	input,
}: {
	tag?: string;
	/** Its 1-based place in its conversation. */
	turn: number;
	input: string;
}): string {
	const line = input.replace(/\s+/g, " ").trim();
	const quoted =
		line.length > LABEL_INPUT_CHARS
			? `${line.slice(0, LABEL_INPUT_CHARS).trimEnd()}…`
			: line;
	return `${tag === undefined ? "" : `${tag} · `}turn ${turn} · "${quoted}"`;
}

/** The characters a case's recorded output is cut under in its label's tip. */
const TIP_OUTPUT_CHARS = 96;

/** A case's recorded output as its label's tip shows it (sequential-testing §4.1 item 6): one line, cut at a word under
 * 96 characters, with an ellipsis. */
export function recordedOutputShortOf(output: string): string {
	const line = output.replace(/\s+/g, " ").trim();
	if (line.length <= TIP_OUTPUT_CHARS) return line;
	const cut = line.lastIndexOf(" ", TIP_OUTPUT_CHARS - 1);
	return `${line.slice(0, cut > 0 ? cut : TIP_OUTPUT_CHARS - 1).trimEnd()}…`;
}

/** A conversation's label: its first case's description, else `hotel · 9 turns`, else its key. */
export function conversationLabelOf({
	key,
	description,
	tag,
	turns,
}: {
	key: string;
	description?: string;
	tag?: string;
	turns?: number;
}): string {
	if (description) return description;
	return tag !== undefined && turns !== undefined
		? `${tag} · ${countOf(turns, "turn")}`
		: key;
}

/**
 * `try`'s first line, the plan before anything is sent (sequential-testing §3.3): `v2 · quick look, then 3 waves of 2–3
 * conversations · up to 63 replays (~$0.14) and 504 judgments · left $4.62`; with `--quick`, `v2 · quick look only: 7
 * replays (~$0.02), 56 judgments · left $4.62`.
 */
export function tryPlanWordsOf({
	version,
	waveSizes,
	replays,
	dollars,
	judgments,
	left,
	isQuick = false,
}: {
	version: string;
	/** Waves 1…n, each its conversations. */
	waveSizes: readonly number[];
	/** What this round may send: the quick look alone, or up to the whole round. */
	replays: number;
	dollars: number;
	judgments: number;
	/** `left $4.62`: the project's budget left. */
	left: string;
	isQuick?: boolean;
}): string {
	const sent = `${countOf(replays, "replay")} (~${dollarsText(dollars)})`;
	if (isQuick)
		return `${version} · quick look only: ${sent}, ${countOf(judgments, "judgment")} · ${left}`;
	const [fewest, most] = [Math.min(...waveSizes), Math.max(...waveSizes)];
	const sizes = fewest === most ? `${most}` : `${fewest}–${most}`;
	const waves = `${countOf(waveSizes.length, "wave")} of ${sizes} conversation${most === 1 ? "" : "s"}`;
	return `${version} · quick look, then ${waves} · up to ${sent} and ${countOf(judgments, "judgment")} · ${left}`;
}

/**
 * A question read on a round's waves so far (sequential-testing §2.6, §3.5), never better nor worse: `holds-more-value:
 * +57 (−30 to +100) · not a verdict`, `· can't tell` once the round stopped; under the bar's `least`, `too few
 * conversations · 3 of 7 judged`.
 */
export function partialQuestionWordsOf({
	name,
	grader,
	winRate,
	difference,
	n,
	needed,
	worked,
	isStopped = false,
}: {
	name: string;
	grader: CriterionGrader;
	winRate?: CaseInterval;
	difference?: CaseInterval;
	/** The conversations judged whole, of the `worked` ones; `needed` for a result. */
	n: number;
	needed: number;
	worked: number;
	isStopped?: boolean;
}): string {
	const interval = winRate ?? difference;
	if (!interval || n < needed)
		return `${name}: ${tooFewJudgedWordsOf({ judged: n, worked, needed }).words}`;
	const score = (value: number) =>
		signedScore(scoreOf(grader, Boolean(winRate), value));
	return `${name}: ${score(interval.value)} (${score(interval.low)} to ${score(interval.high)}) · ${isStopped ? "can't tell" : "not a verdict"}`;
}

/** A complete round that can't tell: `more conversations would settle it: record 4 more`, its `hint:` aside. */
export const moreConversationsHintOf = (more: number): string =>
	`more conversations would settle it: record ${more} more`;

/**
 * A conversation's heading after its label, as the page's ConversationHead and `show <version>/<case>` both say it:
 * ` · 9 turns · recorded 20 Dec` (sequential-testing §4.1 item 6); each part only where it is known.
 */
export function conversationHeadWordsOf({
	turns,
	recordedAt,
}: {
	turns?: number;
	recordedAt?: string;
}): string {
	const turnsWords = turns === undefined ? "" : ` · ${countOf(turns, "turn")}`;
	const recorded = recordedAt
		? ` · recorded ${new Date(recordedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
		: "";
	return `${turnsWords}${recorded}`;
}
