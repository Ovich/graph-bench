// A version's round in waves as the overview tells it (sequential-testing §2.3–§2.6, §3.6, §5): each wave's conversations,
// cases, counts, state, tally and times, the round's totals, its stop and what it left, the outcome said of it; the wave a
// stage under way names, and `show exp:N`'s lines. Built from the facts its records give (`roundFactsOf`), so the page, show
// and the bare status read one RoundView.
import {
	decidedStopWordsOf,
	durationWords,
	fullPastOutOfReachWordsOf,
	type MainResult,
	notReplayedWordsOf,
	type RoundView,
	roundStandingWordOf,
	type StageTimeLeft,
	type StandingWord,
	standingWordOf,
	type WaveState,
	type WaveView,
	waveNameOf,
	waveTallyWordsOf,
} from "@graph-bench/contracts";
import { Cases, experimentLabellingOf, tagValueOf } from "../cases";
import { Compare } from "../compare";
import { plural } from "../lib/plural";
import type {
	ComparisonRecord,
	ExperimentRecord,
	ExperimentSetup,
	Records,
} from "../records";
import { heldReplays } from "./held-replays";
import { judgingTimedOf, replaysTimedOf } from "./stage-times";
import {
	type WaveConversation,
	wave0CasesOf,
	waveReplaysOf,
	workedConversationsOf,
} from "./waves";

/** A version's round as recorded (sequential-testing §2.9). */
type RoundRecord = NonNullable<ExperimentSetup["rounds"]>[string];

/** What a wave's records hold so far: its replays and judgments in, with their times, and its conversations judged whole. */
export interface WaveMeasured {
	replays: { done: number; startedAt?: string; endedAt?: string };
	judgments: {
		done: number;
		/** Answers carried from an earlier draw (T143), never asked again. */
		kept?: number;
		startedAt?: string;
		endedAt?: string;
		left?: StageTimeLeft;
	};
	/** Each of its conversations judged whole, its value on the main question (> 0: won); wave 0 its one pair's. */
	main: Record<string, number>;
	/** What its replays cost. */
	dollars: number;
}

/** What a round is told from: its record, its plan, and what each wave's records hold so far (wave 0 first). */
export interface RoundFacts {
	version: string;
	record: RoundRecord;
	/** The worked conversations, each with its cases, tag and label. */
	conversations: readonly (WaveConversation & { label?: string })[];
	/** Waves 1…n, by conversation key (`setup.waves`). */
	plan: readonly (readonly string[])[];
	replaysPerCase: number;
	judgmentsPerPair: number;
	measured: readonly (WaveMeasured | undefined)[];
	/** A line is under way on it now. */
	isUnderway: boolean;
	/** The main question's word on the round's last comparison, once the round is complete. */
	mainWord?: StandingWord;
}

/** The wave a stage under way is on, and its own count: `judging v2 · wave 2 of 3 · 72 of 128 judgments`. */
export interface WaveUnderway {
	k: number;
	of: number;
	/** `quick look`, `wave 2 of 3`. */
	name: string;
	done: number;
	count: number;
	unit: "replays" | "judgments";
}

const isoMs = (iso: string | undefined) =>
	iso === undefined ? undefined : Date.parse(iso);

const sum = (values: readonly number[]) =>
	values.reduce((total, each) => total + each, 0);

/** Each wave's conversations and cases, wave 0 (each conversation's first case) first. */
function wavesPlannedOf({ conversations, plan }: RoundFacts) {
	const byKey = new Map(conversations.map((each) => [each.key, each]));
	const held = (keys: readonly string[]) =>
		keys.flatMap((key) => byKey.get(key) ?? []);
	const wavePlan = { conversations: plan.map((keys) => [...keys]) };
	return [
		{
			conversations: held(plan.flat()),
			cases: wave0CasesOf(wavePlan, conversations),
		},
		...plan.map((keys) => ({
			conversations: held(keys),
			cases: held(keys).flatMap(({ cases }) => cases),
		})),
	];
}

/** Where a round stands as a whole: what its record and its last wave say. */
function roundStandOf({ record, measured, plan }: RoundFacts) {
	const lastTry = record.tries.at(-1);
	const isJudged = (wave: number) =>
		record.done.some((each) => each.wave === wave);
	const lastWave = plan.length;
	const isComplete = isJudged(lastWave);
	const stop =
		record.stopped && !record.continuedFull ? record.stopped : undefined;
	const isQuick = Boolean(lastTry?.quick) && !isComplete;
	return {
		isJudged,
		isComplete,
		stop,
		isQuick,
		isOpen: !isComplete && !stop && !(isQuick && lastTry?.endedAt),
		measuredOf: (wave: number) => measured[wave],
	};
}

/** A wave's state: judged once recorded so, not replayed past a stop or a quick look, else as far as its counts are. */
function waveStateOf(
	wave: number,
	counts: { replays: number; replaysOf: number; judgments: number },
	stand: ReturnType<typeof roundStandOf>,
	isFirstOpen: boolean,
	isUnderway: boolean,
): WaveState {
	if (stand.isJudged(wave)) return "judged";
	const isLeftOut =
		(stand.stop && wave > stand.stop.afterWave) ||
		(stand.isQuick && !stand.isOpen && wave > 0);
	if (isLeftOut) return "not replayed";
	if (counts.replays >= counts.replaysOf && counts.replaysOf > 0)
		return "judging";
	return counts.replays > 0 || (isFirstOpen && isUnderway)
		? "replaying"
		: "waiting";
}

/** Among a wave's conversations judged whole, those won on the main question; none before one is. */
function tallyOf(
	main: Record<string, number> | undefined,
	keys: readonly string[],
	roundOpen: boolean,
): WaveView["tally"] {
	const values = keys.flatMap((key) =>
		main?.[key] === undefined ? [] : [main[key]],
	);
	if (!values.length) return undefined;
	const won = values.filter((value) => value > 0).length;
	return {
		won,
		of: values.length,
		words: waveTallyWordsOf({ won, of: values.length, roundOpen }),
	};
}

/** About how long the waves left would take, at the rates this round measured; none until both rates are known. */
function minutesAtRatesOf(
	waves: readonly WaveView[],
): ((replays: number, judgments: number) => number) | undefined {
	const spent = (pick: (wave: WaveView) => WaveView["replayed"]) =>
		sum(
			waves.flatMap((wave) => {
				const { startedAt, endedAt } = pick(wave) ?? {};
				const from = isoMs(startedAt);
				const to = isoMs(endedAt);
				return from === undefined || to === undefined ? [] : [to - from];
			}),
		);
	const replayMs = spent((wave) => wave.replayed);
	const judgeMs = spent((wave) => wave.judged);
	const replays = sum(waves.map((wave) => wave.replays.done));
	const judgments = sum(waves.map((wave) => wave.judgments.done));
	if (!replayMs || !judgeMs || !replays || !judgments) return undefined;
	return (toReplay, toJudge) =>
		Math.round(
			(toReplay * replayMs) / replays / 60_000 +
				(toJudge * judgeMs) / judgments / 60_000,
		);
}

/** The outcome said of the round, and the verb next. */
function outcomeOf(
	{ version, mainWord }: RoundFacts,
	stand: ReturnType<typeof roundStandOf>,
	isUnderway: boolean,
): Pick<RoundView, "outcome" | "next"> {
	if (stand.stop)
		return {
			outcome: {
				kind: "steer",
				word:
					stand.stop.why === "guard"
						? `stopped: ${stand.stop.guard} breached`
						: "better out of reach",
				final: true,
			},
			next: { kind: "show", line: `gbench show ${version} --not-won` },
		};
	if (stand.isComplete) {
		const word = mainWord ?? "can't tell";
		return {
			outcome: { kind: "verdict", word, final: true },
			...(word === "better"
				? { next: { kind: "finish", line: `gbench finish ${version}` } }
				: {}),
		};
	}
	if (stand.isQuick && !stand.isOpen)
		return {
			outcome: {
				kind: "steer",
				word: "quick look · not a verdict",
				final: false,
			},
			next: { kind: "try", line: `gbench try ${version}` },
		};
	return {
		outcome: {
			kind: "steer",
			word: isUnderway ? "judging" : "not a verdict",
			final: false,
		},
	};
}

/** A version's round, from its facts. */
export function roundViewOf(facts: RoundFacts): RoundView {
	const { record, plan, replaysPerCase, judgmentsPerPair, isUnderway } = facts;
	const stand = roundStandOf(facts);
	const planned = wavesPlannedOf(facts);
	const replaysOf = waveReplaysOf(
		{ conversations: plan.map((keys) => [...keys]) },
		facts.conversations,
		replaysPerCase,
	);
	const startedAt = record.tries[0]?.at;
	const firstOpen = planned.findIndex((_, wave) => !stand.isJudged(wave));
	let soFarDollars = 0;
	let soFarReplays = 0;
	const waves = planned.map(({ conversations, cases }, wave): WaveView => {
		const measured = stand.measuredOf(wave);
		const replaysCount = replaysOf[wave] ?? 0;
		const judgmentsCount = replaysCount * judgmentsPerPair;
		const replays = Math.min(measured?.replays.done ?? 0, replaysCount);
		const judgments = Math.min(measured?.judgments.done ?? 0, judgmentsCount);
		const state = waveStateOf(
			wave,
			{ replays, replaysOf: replaysCount, judgments },
			stand,
			wave === firstOpen,
			isUnderway,
		);
		soFarDollars += measured?.dollars ?? 0;
		soFarReplays += replays;
		const tally =
			state === "judged"
				? tallyOf(
						measured?.main,
						conversations.map(({ key }) => key),
						stand.isOpen || stand.isQuick,
					)
				: undefined;
		const judgedEnd = isoMs(measured?.judgments.endedAt);
		const round = record.done.find((each) => each.wave === wave)?.round;
		const { startedAt: replayFrom, endedAt: replayTo } =
			measured?.replays ?? {};
		const {
			startedAt: judgeFrom,
			endedAt: judgeTo,
			left,
			kept,
		} = measured?.judgments ?? {};
		return {
			wave,
			conversations: conversations.map(({ key, tag, label }) => ({
				key,
				...(tag ? { tag } : {}),
				...(label ? { label } : {}),
			})),
			cases,
			replays: { done: replays, of: replaysCount },
			judgments: {
				done: judgments,
				of: judgmentsCount,
				...(kept ? { kept } : {}),
			},
			state,
			...(tally ? { tally } : {}),
			...(record.stopped?.afterWave === wave ? { decidedStop: true } : {}),
			...(replayFrom || replayTo
				? {
						replayed: {
							...(replayFrom ? { startedAt: replayFrom } : {}),
							...(replayTo ? { endedAt: replayTo } : {}),
						},
					}
				: {}),
			...(judgeFrom || judgeTo
				? {
						judged: {
							...(judgeFrom ? { startedAt: judgeFrom } : {}),
							...(judgeTo ? { endedAt: judgeTo } : {}),
							...(left ? { left } : {}),
						},
					}
				: {}),
			...(state === "judged" && startedAt && judgedEnd !== undefined
				? {
						soFar: {
							dollars: soFarDollars,
							replays: soFarReplays,
							sinceRoundMs: judgedEnd - Date.parse(startedAt),
						},
					}
				: {}),
			...(round ? { round } : {}),
		};
	});
	const minutesAt = minutesAtRatesOf(waves);
	const shown = waves.map((wave) =>
		wave.state === "not replayed" && minutesAt
			? {
					...wave,
					minutes: minutesAt(wave.replays.of, wave.judgments.of),
				}
			: wave,
	);
	const left = shown.filter(({ state }) => state === "not replayed");
	const lastTry = record.tries.at(-1);
	return {
		...(stand.isQuick ? { quick: true as const } : {}),
		...(lastTry?.full ? { full: true as const } : {}),
		...(record.continuedFull ? { continuedFull: true as const } : {}),
		waves: shown,
		replays: {
			done: sum(shown.map((wave) => wave.replays.done)),
			of: sum(shown.map((wave) => wave.replays.of)),
		},
		judgments: {
			done: sum(shown.map((wave) => wave.judgments.done)),
			of: sum(shown.map((wave) => wave.judgments.of)),
		},
		...(startedAt ? { startedAt } : {}),
		...(!stand.isOpen && lastTry?.endedAt ? { endedAt: lastTry.endedAt } : {}),
		...(stand.stop
			? {
					stopped: {
						afterWave: stand.stop.afterWave,
						why: stand.stop.why,
						...(stand.stop.guard ? { guard: stand.stop.guard } : {}),
						notReplayed: {
							conversations: sum(left.map((wave) => wave.conversations.length)),
							cases: sum(left.map((wave) => wave.cases.length)),
							replays: sum(left.map((wave) => wave.replays.of)),
							judgments: sum(left.map((wave) => wave.judgments.of)),
						},
					},
				}
			: {}),
		...(record.outOfReachAfter === undefined
			? {}
			: { outOfReachAfter: record.outOfReachAfter }),
		...outcomeOf(facts, stand, isUnderway),
	};
}

/** The wave a line under way is on: the first neither judged nor left out, with its own count; none while none is. */
export function waveUnderwayOf(view: RoundView): WaveUnderway | undefined {
	const at = view.waves.find(
		({ state }) => state === "replaying" || state === "judging",
	);
	if (!at) return undefined;
	const of = view.waves.length - 1;
	const isJudging = at.state === "judging";
	const count = isJudging ? at.judgments : at.replays;
	return {
		k: at.wave,
		of,
		name: waveNameOf(at.wave, at.wave === 0 ? undefined : of),
		done: count.done,
		count: count.of,
		unit: isJudging ? "judgments" : "replays",
	};
}

/** `13:43–13:49`, `since 14:06`: from its first replay to its last judgment. */
function waveTimeOf(
	{ replayed, judged }: WaveView,
	clockOf: (iso: string) => string,
): string | undefined {
	const from = replayed?.startedAt ?? judged?.startedAt;
	if (!from) return undefined;
	const to = judged?.endedAt;
	return to ? `${clockOf(from)}–${clockOf(to)}` : `since ${clockOf(from)}`;
}

/** A wave's line: `wave 1 · 3 conversations (hotel, nurse, it) · 24 replays · 192 judgments · <tally> · 13:49–14:06`. */
function waveLineOf(
	wave: WaveView,
	view: RoundView,
	clockOf: (iso: string) => string,
): string {
	const tags = wave.conversations.flatMap(({ tag }) => (tag ? [tag] : []));
	const held = `${plural(wave.conversations.length, "conversation")}${wave.wave > 0 && tags.length ? ` (${tags.join(", ")})` : ""}`;
	const count = ({ done, of }: { done: number; of: number }, unit: string) =>
		done >= of ? plural(of, unit) : `${done} of ${plural(of, unit)}`;
	const isJudged = wave.state === "judged";
	const time = waveTimeOf(wave, clockOf);
	return [
		waveNameOf(wave.wave),
		held,
		...(wave.state === "waiting"
			? []
			: [
					count(wave.replays, "replay"),
					...(isJudged || wave.state === "judging"
						? [count(wave.judgments, "judgment")]
						: []),
				]),
		...(isJudged ? [] : [wave.state]),
		...(wave.tally ? [wave.tally.words] : []),
		...(time && wave.state !== "waiting" ? [time] : []),
		...(wave.decidedStop
			? [decidedStopWordsOf(view.continuedFull ? { continuedFull: true } : {})]
			: []),
	].join(" · ");
}

/**
 * `show exp:N`'s lines of a version's round (§3.6): its head with when it started and how long it took, a line a wave, the
 * waves not replayed together, and after `--full` the wave that put better out of reach.
 */
export function roundShowLinesOf(
	view: RoundView,
	version: string,
	now: number,
	clockOf: (iso: string) => string,
): string[] {
	const { startedAt, endedAt } = view;
	const took = startedAt
		? ` · round started ${clockOf(startedAt)} · ${durationWords((endedAt ? Date.parse(endedAt) : now) - Date.parse(startedAt))}${endedAt ? "" : " so far"}`
		: "";
	const left = view.waves.filter(({ state }) => state === "not replayed");
	const [first] = left;
	const last = left.at(-1);
	return [
		`  ${version}${took}`,
		...view.waves
			.filter(({ state }) => state !== "not replayed")
			.map((wave) => `    ${waveLineOf(wave, view, clockOf)}`),
		...(first && last
			? [
					`    ${
						notReplayedWordsOf({
							version,
							first: first.wave,
							last: last.wave,
							conversations: sum(left.map((wave) => wave.conversations.length)),
							replays: sum(left.map((wave) => wave.replays.of)),
							judgments: sum(left.map((wave) => wave.judgments.of)),
							after: view.stopped ? "stop" : "quick look",
						}).show
					}`,
				]
			: []),
		...(view.outOfReachAfter === undefined
			? []
			: [`    ${fullPastOutOfReachWordsOf(view.outOfReachAfter)}`]),
	];
}

// --- from the records ---

/** The worked conversations as the waves took them at `start`, each tagged by its first case's balance-key value. */
function conversationsIn(
	records: Records,
	{ setup }: ExperimentRecord,
): WaveConversation[] {
	const { read } = setup.file;
	const { tuning, test = [] } = setup.cases;
	const { balance } = read.cases;
	const tagsOf = new Map(
		balance && !read.workOn.step
			? records
					.poolOf(read.workOn.graph)
					.map((entry) => [entry.case, tagValueOf(entry.tags, balance)])
			: [],
	);
	return workedConversationsOf(
		Cases.named(records, [...tuning, ...test]),
		tuning,
		({ sourceRun }) => tagsOf.get(sourceRun),
	);
}

/** Those conversations, each with its label (`Cases`' labelling: its first case's description, else its tag and turns). */
function labelledConversationsIn(
	records: Records,
	experiment: ExperimentRecord,
): (WaveConversation & { label?: string })[] {
	const labelOf = new Map(
		experimentLabellingOf(records, experiment).conversationHeads.map(
			({ key, label }) => [key, label],
		),
	);
	return conversationsIn(records, experiment).map((each) => {
		const label = labelOf.get(each.key);
		return label ? { ...each, label } : each;
	});
}

const isoOf = (ms: number | undefined) =>
	ms === undefined ? undefined : new Date(ms).toISOString();

/** The comparison drawn after a wave: the one its record names, else the newest of the version drawn after it. */
function waveComparisonOf(
	records: Records,
	{ n }: ExperimentRecord,
	version: string,
	record: RoundRecord,
	wave: number,
): ComparisonRecord | undefined {
	const named = record.done.find((each) => each.wave === wave)?.comparison;
	const drawn = records.comparisons
		.of(n)
		.filter(({ setup }) => setup.b === version && setup.a !== version);
	return named === undefined
		? drawn.findLast(({ setup }) => setup.wave?.k === wave)
		: drawn.find((each) => each.n === named);
}

/** The main question's verdict on a comparison: the first that is no guard. */
const mainVerdictOf = (records: Records, comparison: ComparisonRecord) =>
	Compare.stateOf(records, comparison.n)?.verdicts.find(
		({ guardrail }) => guardrail === undefined,
	);

/** Each conversation judged whole on the comparison, its value on the main question: its cases' differences averaged. */
function mainByConversationOf(
	records: Records,
	comparison: ComparisonRecord,
): Record<string, number> {
	const { threads } = comparison.setup;
	const byConversation = Map.groupBy(
		mainVerdictOf(records, comparison)?.deltas ?? [],
		(each) => threads[each.case] ?? each.case,
	);
	return Object.fromEntries(
		[...byConversation].map(([key, deltas]) => [
			key,
			sum(deltas.map(({ delta }) => delta)) / deltas.length,
		]),
	);
}

/** A wave's judgments, asked and kept, and their times, on the comparison drawn after it. */
function judgmentsMeasuredOf(
	records: Records,
	comparison: ComparisonRecord | undefined,
): WaveMeasured["judgments"] {
	if (!comparison) return { done: 0 };
	const files = Compare.stateOf(records, comparison.n)?.files ?? [];
	const done = sum(files.map(({ answered }) => answered));
	const of = sum(files.map(({ items }) => items));
	const kept = sum(
		comparison.setup.files
			.filter(({ reused }) => reused)
			.map(({ items }) => items.length),
	);
	const timed = judgingTimedOf(records, [comparison]);
	const endedAt = done >= of && of > 0 ? timed.doneAt.at(-1) : undefined;
	return {
		done,
		...(kept ? { kept } : {}),
		...(timed.startedAt === undefined
			? {}
			: { startedAt: isoOf(timed.startedAt) }),
		...(endedAt === undefined ? {} : { endedAt: isoOf(endedAt) }),
	};
}

/** What each wave's records hold: its own replays (wave 0's one a case reused after), its judgments and tally. */
function measuredIn(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	record: RoundRecord,
	planned: ReturnType<typeof wavesPlannedOf>,
): WaveMeasured[] {
	const held = heldReplays(records, experiment).filter(
		(each) => each.version === version,
	);
	const quickLook = new Set(planned[0]?.cases);
	// wave 0's replay of a case is its first; the waves after it fill the case up
	const firstK = new Map<string, number>();
	for (const { caseName, k } of held)
		firstK.set(caseName, Math.min(k, firstK.get(caseName) ?? k));
	const isQuickLookReplay = ({ caseName, k }: (typeof held)[number]) =>
		quickLook.has(caseName) && firstK.get(caseName) === k;
	const costOf = new Map(
		records.samples
			.headsNamed(held.map(({ sampleId }) => sampleId))
			.map(({ id, cost }) => [id, cost]),
	);
	return planned.map(({ cases }, wave) => {
		const of = new Set(cases);
		const its = held.filter(
			(each) =>
				of.has(each.caseName) && isQuickLookReplay(each) === (wave === 0),
		);
		const timed = replaysTimedOf(records, experiment, its);
		const comparison = waveComparisonOf(
			records,
			experiment,
			version,
			record,
			wave,
		);
		return {
			replays: {
				done: its.length,
				...(timed.startedAt === undefined
					? {}
					: { startedAt: isoOf(timed.startedAt) }),
				...(timed.doneAt.length ? { endedAt: isoOf(timed.doneAt.at(-1)) } : {}),
			},
			judgments: judgmentsMeasuredOf(records, comparison),
			main: comparison ? mainByConversationOf(records, comparison) : {},
			dollars: sum(its.map(({ sampleId }) => costOf.get(sampleId) ?? 0)),
		};
	});
}

/**
 * A version's round in waves as its records hold it; none before its first round in waves (an older experiment, the
 * original, a version judged whole).
 */
export function roundViewIn(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	isUnderway: boolean,
): RoundView | undefined {
	const { setup } = experiment;
	const record = setup.rounds?.[version];
	const plan = setup.waves?.conversations;
	if (!record || !plan?.length) return undefined;
	const facts: Omit<RoundFacts, "measured"> = {
		version,
		record,
		conversations: labelledConversationsIn(records, experiment),
		plan,
		replaysPerCase: setup.replays,
		judgmentsPerPair: setup.rubric.criteria.reduce(
			(sum, { grader }) => sum + (grader === "programmatic" ? 0 : 2),
			0,
		),
		isUnderway,
	};
	const measured = measuredIn(
		records,
		experiment,
		version,
		record,
		wavesPlannedOf({ ...facts, measured: [] }),
	);
	const last = waveComparisonOf(
		records,
		experiment,
		version,
		record,
		plan.length,
	);
	const main = last && mainVerdictOf(records, last);
	return roundViewOf({
		...facts,
		measured,
		...(main ? { mainWord: standingWordOf(main) } : {}),
	});
}

/**
 * A version's main question (the first that is no guard) on a comparison, as the lists' chart column draws it: its
 * interval, the noise band, and its one word, a round's partial read included (sequential-testing §2.8).
 */
export function mainResultOf(
	records: Records,
	comparison: ComparisonRecord,
	round?: RoundView,
): MainResult | undefined {
	const verdict = mainVerdictOf(records, comparison);
	if (!verdict) return undefined;
	const { reading, winRate, difference, spread, n, needed } = verdict;
	return {
		version: comparison.setup.b,
		question: reading,
		...(winRate ? { winRate } : {}),
		...(difference ? { difference } : {}),
		...(spread ? { spread } : {}),
		n,
		needed,
		word: roundStandingWordOf(verdict, round?.stopped),
	};
}
