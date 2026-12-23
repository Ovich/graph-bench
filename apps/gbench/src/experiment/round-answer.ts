// What a version's round in waves comes to, said alike by `try` and `show <version>` (sequential-testing §3.5, §3.7;
// parity P2, P3): a stop, a quick look, or a complete round's verdict with its waves' line; and its JSON (outcome, waves,
// stop, next) from the RoundView the page reads, so the CLI and the page never disagree.
import {
	guardVetoWordsOf,
	moreConversationsHintOf,
	notReplayedWordsOf,
	partialQuestionWordsOf,
	quickLookWordsOf,
	type RoundView,
	roundWavesWordsOf,
	stopHintOf,
	stopWordsOf,
} from "@graph-bench/contracts";
import { experimentLabellingOf } from "../cases";
import { Compare } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { roundViewIn } from "./round-view";
import { leftText, type VersionVerdict, verdictLines } from "./verdict-words";

/** A round's JSON (§3.7), beside what the answer already carries. */
export interface RoundData {
	outcome: RoundView["outcome"];
	waves: {
		wave: number;
		state: string;
		conversations: number;
		/** Each case of the wave, with its label (SQ7's: the tags' description, a cached one, else the fallback). */
		cases: { case: string; label?: string }[];
		replays: { done: number; of: number };
		judgments: { done: number; of: number };
		notWon?: number;
	}[];
	stopped: {
		afterWave: number;
		why: "futility" | "guard";
		guard?: string;
	} | null;
	/** Whether the conversations held back were read, by `finish`. */
	heldBackRead: boolean;
	next?: { kind: "try" | "finish" | "show"; line: string };
	round: RoundView;
}

/** A round's answer where it gives no verdict: its text, its next lines, its JSON, and its Activity line. */
interface RoundTold {
	text: string;
	next: string[];
	data: RoundData;
	said?: string;
}

/** `next.kind` of a line: the verb it runs; none for an `ask:` or `hint:` line. */
const nextOf = (line: string | undefined): RoundData["next"] => {
	const verb = /^gbench (try|finish|show)\b/.exec(line ?? "")?.[1] as
		| "try"
		| "finish"
		| "show"
		| undefined;
	return verb && line ? { kind: verb, line } : undefined;
};

/** The round's JSON from its view; `next` the answer's own first runnable line. */
function roundDataOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	round: RoundView,
	nextLines: readonly string[],
): RoundData {
	const next = nextOf(nextLines.find((line) => line.startsWith("gbench ")));
	const { labelOf } = experimentLabellingOf(records, experiment);
	return {
		outcome: round.outcome,
		waves: round.waves.map((wave) => ({
			wave: wave.wave,
			state: wave.state,
			conversations: wave.conversations.length,
			cases: wave.cases.map((name) => {
				const label = labelOf(name);
				return { case: name, ...(label ? { label } : {}) };
			}),
			replays: wave.replays,
			judgments: { done: wave.judgments.done, of: wave.judgments.of },
			...(wave.tally ? { notWon: wave.tally.of - wave.tally.won } : {}),
		})),
		stopped: round.stopped
			? {
					afterWave: round.stopped.afterWave,
					why: round.stopped.why,
					...(round.stopped.guard ? { guard: round.stopped.guard } : {}),
				}
			: null,
		heldBackRead: records.comparisons
			.of(experiment.n)
			.some(({ setup }) => setup.b === version && setup.set === "test"),
		...(next ? { next } : {}),
		round,
	};
}

/** The comparison drawn after a wave of the version's round: the one its record names. */
function waveComparisonOf(
	records: Records,
	{ setup }: ExperimentRecord,
	version: string,
	wave: number,
): ComparisonRecord | undefined {
	const n = setup.rounds?.[version]?.done.find(
		(each) => each.wave === wave,
	)?.comparison;
	return n === undefined ? undefined : records.comparisons.get(n);
}

/** Each question as a wave's comparison reads it so far: never better nor worse (§2.6). */
function partialLinesOf(
	records: Records,
	comparison: ComparisonRecord | undefined,
	worked: number,
	isStopped: boolean,
): string[] {
	const verdicts = comparison
		? (Compare.stateOf(records, comparison.n)?.verdicts ?? [])
		: [];
	return verdicts.map(
		(verdict) =>
			`  ${partialQuestionWordsOf({
				name: verdict.reading,
				grader: verdict.grader,
				...(verdict.winRate ? { winRate: verdict.winRate } : {}),
				...(verdict.difference ? { difference: verdict.difference } : {}),
				n: verdict.n,
				needed: verdict.needed,
				worked,
				isStopped,
			})}`,
	);
}

/** The waves after `afterWave`, as the round counts them: their conversations, replays and judgments. */
function leftAfter(round: RoundView, afterWave: number) {
	const left = round.waves.filter(({ wave }) => wave > afterWave);
	const sum = (of: (each: (typeof left)[number]) => number) =>
		left.reduce((total, each) => total + of(each), 0);
	return {
		first: afterWave + 1,
		last: round.waves.length - 1,
		conversations: sum((each) => each.conversations.length),
		replays: sum((each) => each.replays.of - each.replays.done),
		judgments: sum((each) => each.judgments.of - each.judgments.done),
	};
}

/**
 * A round that gives no verdict, as `try` and `show` both answer it: stopped (its stop, the questions read so far, what
 * was not sent, the cost), or a quick look (its tally, the questions not a verdict, what a later try continues). None
 * for a version with no round in waves, or one complete or under way.
 */
export function roundToldOf(
	records: Records,
	experiment: ExperimentRecord,
	verdict: VersionVerdict,
): RoundTold | undefined {
	const { version } = verdict;
	const round = roundViewIn(records, experiment, version, false);
	if (round?.outcome.word === "quick look · not a verdict")
		return quickLookTold(records, experiment, verdict, round);
	if (!round?.stopped) return undefined;
	const { afterWave, why, guard } = round.stopped;
	const stop = why === "guard" ? { why, guard: guard ?? "" } : { why };
	const worked = round.waves[0]?.conversations.length ?? 0;
	const tally = round.waves[afterWave]?.tally;
	const left = leftAfter(round, afterWave);
	const [head = version] = verdictLines(records, verdict);
	const next = [stopHintOf(stop), gbenchLine("show", version, "--not-won")];
	const lines = [
		head,
		`  ${stopWordsOf({
			...stop,
			afterWave,
			counted: tally?.of ?? 0,
			worked,
			won: tally?.won ?? 0,
		})}`,
		...partialLinesOf(
			records,
			waveComparisonOf(records, experiment, version, afterWave),
			worked,
			true,
		),
		...(left.conversations
			? [`  ${notReplayedWordsOf({ version, ...left, after: "stop" }).answer}`]
			: []),
		`  cost ${moneyText(verdict.cost)} · ${leftText(records)}`,
	];
	return {
		text: lines.join("\n"),
		next,
		data: roundDataOf(records, experiment, version, round, next),
	};
}

function quickLookTold(
	records: Records,
	experiment: ExperimentRecord,
	{ version }: VersionVerdict,
	round: RoundView,
): RoundTold {
	const [quickLook] = round.waves;
	const worked = quickLook?.conversations.length ?? 0;
	const words = quickLookWordsOf({
		version,
		replays: quickLook?.replays.done ?? 0,
		judgments: quickLook?.judgments.of ?? 0,
		won: quickLook?.tally?.won ?? 0,
		of: quickLook?.tally?.of ?? worked,
	});
	const left = leftAfter(round, 0);
	const next = [gbenchLine("try", version)];
	return {
		text: [
			words.answer,
			...partialLinesOf(
				records,
				waveComparisonOf(records, experiment, version, 0),
				worked,
				false,
			),
			...(left.conversations
				? [
						`  ${notReplayedWordsOf({ version, ...left, after: "quick look" }).answer}`,
					]
				: []),
		].join("\n"),
		next,
		data: roundDataOf(records, experiment, version, round, next),
		said: words.activity,
	};
}

/**
 * A complete round's verdict, as `try` and `show` both say it: today's verdict lines with the waves' line before the
 * cost, each guard breached said with what `finish` will do (its next never `finish`, §2.5), a can't tell with how many
 * more conversations would settle it; and the round's JSON. Unchanged for a version with no complete round in waves.
 */
export function roundVerdictOf(
	records: Records,
	experiment: ExperimentRecord,
	verdict: VersionVerdict,
	lines: readonly string[],
	next: readonly string[],
): { lines: string[]; next: string[]; data?: RoundData } {
	const round = roundViewIn(records, experiment, verdict.version, false);
	if (round?.outcome.kind !== "verdict")
		return { lines: [...lines], next: [...next] };
	const state = Compare.stateOf(records, verdict.comparison);
	const verdicts = state?.verdicts ?? [];
	const breached = verdicts.filter(({ guardrail }) => guardrail === "breached");
	const main = verdicts.find(({ guardrail }) => guardrail === undefined);
	const more =
		round.outcome.word === "can't tell" && main && state
			? Compare.doubtOf(main, state.confidence).more
			: undefined;
	const lastWave = round.waves.length - 1;
	const extra = [
		...breached.map(({ reading }) => `  ${guardVetoWordsOf(reading)}`),
		`  ${roundWavesWordsOf({ lastWave, replays: round.replays.done, judgments: round.judgments.done })}`,
	];
	const cost = lines.at(-1) ?? "";
	const vetoed = breached.length
		? next.map((line) =>
				line.startsWith("gbench finish")
					? gbenchLine("show", verdict.version, "--not-won")
					: line,
			)
		: [...next];
	const said = [...(more ? [moreConversationsHintOf(more)] : []), ...vetoed];
	return {
		lines: [...lines.slice(0, -1), ...extra, cost],
		next: said,
		data: roundDataOf(records, experiment, verdict.version, round, said),
	};
}
