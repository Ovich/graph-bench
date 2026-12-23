// A version's round run wave by wave (sequential-testing §2.4): the quick look (wave 0) first, then waves 1…n of the
// plan's conversations; each wave's missing replays checked against the budget and sent, then the comparison with the
// original drawn on every sample held (T143 keeps earlier answers) and judged; after each wave but the last, a version
// that can no longer read better stops there, its stop final for a plain `try`. `--quick` stops after wave 0, `--full`
// never stops early and continues a stopped round. The round's record (`setup.rounds`) is kept as it goes; the plan is
// said first, each wave's tally once it is judged (§3.3, §3.4).
import {
	type ComparisonWave,
	tryPlanWordsOf,
	unreachableAtBarWordsOf,
	waveJudgedWordsOf,
	waveTallyWordsOf,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { Compare, type WorkedConversation } from "../compare";
import type { VerbContext } from "../lib/verb-handler";
import type {
	ComparisonRecord,
	ExperimentRecord,
	Records,
	RoundRecord,
	VersionRecord,
} from "../records";
import { Replay } from "../replay";
import { originalIn } from "./experiment-state";
import { finalStepOf } from "./final-step";
import type { ReplaysDone } from "./replays-text";
import { wavesAtStart } from "./round-plan";
import { roundViewIn } from "./round-view";
import { scored } from "./scored";
import { judgedNow, versionReplayed } from "./trying";
import { leftText } from "./verdict";
import { wave0CasesOf, workedConversationsOf } from "./waves";
import { lackingOf, type Ways } from "./working";

interface RoundAsked {
	isQuick: boolean;
	isFull: boolean;
	/** `--until replays`: every wave replayed, no judge, no stop. */
	isReplaysOnly: boolean;
	/** How many replays a case asks in all. */
	replays: number;
	/** The same line, run again to go on. */
	againLine: string;
}

/** How a round ended for this line. */
export type RoundEnd =
	/** Every wave there is judged, or none to run: the verdict reads the whole. */
	| { kind: "complete"; outOfReachAfter?: number }
	| { kind: "quick look" }
	/** Stopped, by this line or an earlier one (nothing sent then): its answer reads the round's record. */
	| { kind: "stopped" }
	| { kind: "replayed"; done: ReplaysDone }
	/** Better out of reach before anything is sent: fewer conversations than a result needs. */
	| { kind: "out of reach"; conversations: number; needed: number };

/** The experiment's waves as its plan holds them, each one's conversations with their cases. */
interface RoundPlan {
	/** Waves 1…n, each its conversations. */
	waves: WorkedConversation[][];
	/** Wave 0's cases: each conversation's first. */
	wave0: string[];
	worked: WorkedConversation[];
}

/** The plan fixed at start, or made now for an older experiment and kept, so every round reads the same. */
function planOf(records: Records, experiment: ExperimentRecord): RoundPlan {
	const { n, setup } = experiment;
	const { tuning, test = [] } = setup.cases;
	const cases = Cases.named(records, [...tuning, ...test]);
	let plan = setup.waves;
	if (!plan) {
		plan = wavesAtStart(records, setup.file.read, cases, tuning).plan;
		const now = records.experiments.get(n) as ExperimentRecord;
		records.experiments.setup(n, { ...now.setup, waves: plan });
	}
	const conversations = workedConversationsOf(cases, tuning, () => undefined);
	const casesOf = new Map(conversations.map(({ key, cases }) => [key, cases]));
	const waves = plan.conversations.map((keys) =>
		keys.map((key) => ({ key, cases: casesOf.get(key) ?? [] })),
	);
	return {
		waves,
		wave0: wave0CasesOf(plan, conversations),
		worked: waves.flat(),
	};
}

/** The cases a wave replays. */
const casesOfWave = (plan: RoundPlan, wave: number): string[] =>
	wave === 0
		? plan.wave0
		: (plan.waves[wave - 1] ?? []).flatMap(({ cases }) => cases);

/** The conversations whose every pair a wave's comparison holds: all on their one pair at wave 0, else waves 1…k. */
const countedAfter = (plan: RoundPlan, wave: number): string[] =>
	(wave === 0 ? plan.worked : plan.waves.slice(0, wave).flat()).map(
		({ key }) => key,
	);

const roundOfVersion = (
	records: Records,
	n: number,
	version: string,
): RoundRecord | undefined =>
	records.experiments.get(n)?.setup.rounds?.[version];

/** The experiment as the records hold it now, asking `replays` a case from here on. */
function askingReplays(
	records: Records,
	n: number,
	replays: number,
): ExperimentRecord {
	const held = records.experiments.get(n) as ExperimentRecord;
	const setup = { ...held.setup, replays };
	records.experiments.setup(n, setup);
	return { ...held, setup };
}

/**
 * A plain round's stop before wave 0, nothing sent (sequential-testing §2.5): fewer conversations than a result needs at
 * the bar a comparison drawn now would have; none once a wave of it is judged, or with `--full`, `--quick` or `--until`.
 */
export function outOfReachBeforeOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	asked: Pick<RoundAsked, "isQuick" | "isFull" | "isReplaysOnly">,
): { conversations: number; needed: number } | undefined {
	if (asked.isFull || asked.isQuick || asked.isReplaysOnly) return undefined;
	if (experiment.setup.rounds?.[version]?.done.length) return undefined;
	const { conversations, least } = Compare.evidenceFor(
		{ records },
		judgedNow(records, experiment),
		{ a: originalIn(records, experiment), b: version },
	);
	return conversations < least ? { conversations, needed: least } : undefined;
}

/**
 * Replays sent on every case at once, then read whole: a round judged whole asked more replays a case, or `--until
 * replays`, which asks no judge to read a wave by.
 */
async function moreReplays(
	context: VerbContext<Records>,
	ways: Ways,
	version: VersionRecord,
	experiment: ExperimentRecord,
	asked: RoundAsked,
): Promise<RoundEnd> {
	const done = await versionReplayed(context, ways, version, {
		experiment,
		againLine: asked.againLine,
		replays: asked.replays,
	});
	askingReplays(context.records, experiment.n, asked.replays);
	return asked.isReplaysOnly
		? { kind: "replayed", done }
		: { kind: "complete" };
}

/** `try`'s first line (§3.3): the plan, what this line may send at most, and the budget left. */
function planWordsOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	plan: RoundPlan,
	asked: RoundAsked,
): string {
	const through = finalStepOf(experiment.setup.file.read);
	const casesOf = asked.isQuick ? plan.wave0 : experiment.setup.cases.tuning;
	const found = Cases.named(records, casesOf);
	const replays = lackingOf(
		records,
		{
			...experiment,
			setup: {
				...experiment.setup,
				cases: { tuning: casesOf },
			},
		},
		[version],
		asked.isQuick ? 1 : asked.replays,
	);
	const perReplay = found.length
		? found.reduce(
				(sum, each) => sum + Replay.estimate(records, each, through).cost,
				0,
			) / found.length
		: 0;
	return tryPlanWordsOf({
		version,
		waveSizes: plan.waves.map((wave) => wave.length),
		replays,
		dollars: replays * perReplay,
		judgments: Compare.judgmentsFor(
			judgedNow(records, experiment).criteria,
			replays,
		),
		left: leftText(records),
		isQuick: asked.isQuick,
	});
}

/** Said once a wave but the last is judged (§3.4): `v2 · wave 1 of 3 · won 3 of 3 so far · not a verdict yet`. */
function waveSaidOf(
	records: Records,
	n: number,
	version: string,
	wave: number,
): string {
	const experiment = records.experiments.get(n) as ExperimentRecord;
	const view = roundViewIn(records, experiment, version, true);
	const tally = view?.waves[wave]?.tally;
	return waveJudgedWordsOf({
		version,
		wave,
		waves: (view?.waves.length ?? 1) - 1,
		tally: waveTallyWordsOf({
			won: tally?.won ?? 0,
			of: tally?.of ?? 0,
			roundOpen: true,
		}),
	});
}

/** The version's round, run from where its record leaves it; how it ended. */
export async function roundRun(
	context: VerbContext<Records>,
	ways: Ways,
	version: VersionRecord,
	experiment: ExperimentRecord,
	asked: RoundAsked,
): Promise<RoundEnd> {
	const { records } = context;
	const { n } = experiment;
	const { name } = version;
	const plan = planOf(records, experiment);
	const recorded = roundOfVersion(records, n, name);
	if (recorded?.stopped && !asked.isFull) return { kind: "stopped" };
	if (!lackingOf(records, experiment, [name], asked.replays))
		return { kind: "complete" };
	// no judge to read a wave by: every replay missing at once, no round begun; a later try reads them whole
	if (
		asked.isReplaysOnly ||
		recorded?.done.some(({ wave }) => wave === plan.waves.length)
	)
		return await moreReplays(context, ways, version, experiment, asked);
	const before = outOfReachBeforeOf(records, experiment, name, asked);
	if (before) {
		context.say?.(`${name} · ${unreachableAtBarWordsOf(before.conversations)}`);
		return { kind: "out of reach", ...before };
	}
	context.say?.(planWordsOf(records, experiment, name, plan, asked));
	const original = originalIn(records, experiment);
	const bar = () =>
		Compare.evidenceFor({ records }, judgedNow(records, experiment), {
			a: original,
			b: name,
		});
	const at = () => context.clock().toISOString();
	let round: RoundRecord = {
		...(recorded ?? { wave0: plan.wave0, done: [], tries: [] }),
		...(recorded?.stopped ? { continuedFull: true as const } : {}),
	};
	round.tries = [
		...round.tries,
		{
			at: at(),
			...(asked.isQuick ? { quick: true as const } : {}),
			...(asked.isFull ? { full: true as const } : {}),
		},
	];
	const keep = (changed: Partial<RoundRecord>) => {
		round = { ...round, ...changed };
		records.experiments.round(n, name, round);
	};
	keep({});
	const tryRound = round.tries.length;
	try {
		return await wavesRun(context, ways, version, plan, asked, {
			n,
			round: () => round,
			keep,
			tryRound,
			original,
			bar,
		});
	} finally {
		keep({
			tries: round.tries.map((each, index) =>
				index === tryRound - 1 ? { ...each, endedAt: at() } : each,
			),
		});
	}
}

interface RoundKept {
	/** The experiment's number. */
	n: number;
	round: () => RoundRecord;
	keep: (changed: Partial<RoundRecord>) => void;
	/** This line's try, from 1. */
	tryRound: number;
	original: string;
	bar: () => { confidence: number; least: number };
}

/** Waves from the first not judged to the last this line runs. */
async function wavesRun(
	context: VerbContext<Records>,
	ways: Ways,
	version: VersionRecord,
	plan: RoundPlan,
	asked: RoundAsked,
	{ n, round, keep, tryRound, original, bar }: RoundKept,
): Promise<RoundEnd> {
	const { records } = context;
	const { name } = version;
	const of = plan.waves.length;
	const judged = round().done.map(({ wave }) => wave);
	const first = judged.length ? Math.max(...judged) + 1 : 0;
	const last = asked.isQuick ? 0 : of;
	for (let wave = first; wave <= last; wave++) {
		const done = await versionReplayed(context, ways, version, {
			experiment: records.experiments.get(n) as ExperimentRecord,
			againLine: asked.againLine,
			cases: casesOfWave(plan, wave),
			replays: wave === 0 ? 1 : asked.replays,
		});
		const experiment = askingReplays(records, n, asked.replays);
		if (done.sent)
			context.say?.(
				`  ${name}: ${wave === 0 ? "quick look" : `wave ${wave} of ${of}`} replayed; its outputs wait for the judging agent`,
			);
		const [comparison] = (await scored(
			context,
			judgedNow(records, experiment),
			[
				{
					a: original,
					b: name,
					wave: {
						k: wave,
						of,
						complete: wave === of,
						counted: countedAfter(plan, wave),
					},
				},
			],
			asked.againLine,
			ways.wait,
		)) as [ComparisonRecord];
		keep({
			done: [
				...round().done.filter((each) => each.wave !== wave),
				{
					wave,
					comparison: comparison.n,
					at: context.clock().toISOString(),
					round: tryRound,
				},
			],
		});
		if (asked.isQuick) return { kind: "quick look" };
		if (wave === of) break;
		context.say?.(waveSaidOf(records, n, name, wave));
		const stop = Compare.roundStop(records, comparison, {
			worked: plan.worked,
			replays: asked.replays,
			recomputed: bar(),
		});
		if (!stop) continue;
		if (asked.isFull) {
			if (stop.why === "futility" && round().outOfReachAfter === undefined)
				keep({ outOfReachAfter: wave });
			continue;
		}
		keep({
			stopped: {
				afterWave: wave,
				why: stop.why,
				...(stop.why === "guard" ? { guard: stop.guard } : {}),
				at: context.clock().toISOString(),
			},
		});
		return { kind: "stopped" };
	}
	if (asked.isQuick) return { kind: "quick look" };
	const { outOfReachAfter } = round();
	return {
		kind: "complete",
		...(outOfReachAfter === undefined ? {} : { outOfReachAfter }),
	};
}

/**
 * The wave a version's round stands at while it is left open (stopped, a quick look, or cut short): the wave its last
 * judged comparison was drawn after; none for a round complete, or a version with no round in waves. A re-ask of the
 * questions judges what it holds there again, never its replays sent to the full set (sequential-testing §2.9).
 */
export function waveLeftOpenOf(
	records: Records,
	{ setup }: ExperimentRecord,
	version: string,
): ComparisonWave | undefined {
	const round = setup.rounds?.[version];
	const waves = setup.waves?.conversations.length ?? 0;
	if (!round || round.done.some(({ wave }) => wave === waves)) return undefined;
	const last = round.done.at(-1);
	return last && records.comparisons.get(last.comparison)?.setup.wave;
}

/** A re-ask drawn on a round left open: its wave's record names the comparison drawn now, so the round reads it. */
export function keepWaveDrawn(
	records: Records,
	n: number,
	drawn: ComparisonRecord,
): void {
	const { b: version, wave } = drawn.setup;
	const round = records.experiments.get(n)?.setup.rounds?.[version];
	if (!wave || !round) return;
	records.experiments.round(n, version, {
		...round,
		done: round.done.map((each) =>
			each.wave === wave.k ? { ...each, comparison: drawn.n } : each,
		),
	});
}
