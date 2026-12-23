// A stage, the one way the page and the CLI both tell where an experiment's line stands: what its count under way counts,
// its words (`judging v21 · 40 of 72 judgments, about 4 min left`), how it goes (stage-pace.ts), each stage of its track
// timed by its records (stage-times.ts), and how the experiment ended. Overview lists experiments with it.
import {
	type ExperimentLine,
	type ExperimentStage,
	type ExperimentState,
	type OverviewVersion,
	type RoundView,
	type StageCount,
	stageAtOf,
	stageNameOf,
} from "@graph-bench/contracts";
import type { ComparisonRecord, Records } from "../records";
import { Work } from "./line-queue";
import { type WaveUnderway, waveUnderwayOf } from "./round-view";
import {
	inFlightWords,
	judgingStalledWords,
	replaysStalledWords,
} from "./stage-pace";
import { stageTimesOf } from "./stage-times";
import {
	isLeft,
	judgingIn,
	type Standing,
	type TrackKind,
} from "./version-standing";

/** What a stage's count counts. */
const unitOf = (kind: TrackKind) =>
	kind === "judging" ? "judgments" : "replays";

/**
 * A round in waves under way, in the words the page and the CLI both say: `judging v2 · wave 2 of 3 · 72 of 128 judgments`,
 * `replaying v2 · quick look · 3 of 7 replays` (sequential-testing §3.4); its waves all judged or left, `v2 judged`. The
 * count is the standing's, which roundOf takes from the same wave: the stage's kind, counts and words one source.
 */
function waveWordsOf(
	wave: WaveUnderway | undefined,
	{ kind, done, of }: Standing,
	version: string,
	paceWords = "",
): Pick<ExperimentStage, "words" | "countWords"> {
	if (!wave) return { words: `${version} judged` };
	const verb = kind === "judging" ? "judging" : "replaying";
	const countWords = `${verb} ${version} · ${wave.name} · ${done} of ${of} ${unitOf(kind)}`;
	return { words: `${countWords}${paceWords}`, countWords };
}

/**
 * A standing in the words the page and the CLI both say: `replaying v21 · 7 of 18 replays`, `judging v21 · 40 of 72
 * judgments`; `countWords` the words up to its count, without the pace, the rate limit or `stopped` after it (none when
 * all is in).
 */
function stageWordsOf(
	{ kind, done, of, doing }: Standing,
	version: string,
	isUnderway: boolean,
	paceWords = "",
): Pick<ExperimentStage, "words" | "countWords"> {
	// all in is done, the line under way or not (V2-28): it waits on what comes next, never replays what is in
	if (done === of && (of > 0 || !isUnderway))
		return {
			words:
				kind === "judging"
					? `${version} judged`
					: kind === "held-back-check"
						? "held-back check done"
						: `${version} replayed`,
		};
	const count = `${done} of ${of} ${unitOf(kind)}`;
	const countWords =
		kind === "judging"
			? `judging ${version} · ${count}`
			: kind === "held-back-check"
				? `held-back check · ${count}`
				: `replaying ${kind === "original-replays" ? "the original" : version} · ${count}`;
	return {
		words: `${countWords}${paceWords}${doing === "waiting on the rate limit" ? " · waiting on the rate limit" : ""}${isUnderway ? "" : ", stopped"}`,
		countWords,
	};
}

/** When the count under way last moved, from its records alone: its newest item in, else when the stage started. */
function lastMoveOf({ timed }: Standing): string | undefined {
	const at = timed.doneAt.at(-1) ?? timed.startedAt;
	return at === undefined ? undefined : new Date(at).toISOString();
}

/**
 * How the count under way goes, after it: its time left, told from the records' times (T150), judging's rate first
 * (T144); W-3b the replays in flight a minute with none back; W-3 stalled in their place, far past the pace, with what it
 * waits on.
 */
function stageTailWordsOf(
	records: Records,
	standing: Standing,
	version: string,
	{
		paceWords: leftWords,
		perMinute,
	}: { paceWords: string; perMinute?: number },
): string {
	if (standing.kind === "judging")
		return (
			judgingStalledWords(lastMoveOf(standing), Date.now(), perMinute) ||
			leftWords
		);
	const inFlight = Work.inFlight(records);
	const server =
		standing.kind === "original-replays" ? "the original" : version;
	return (
		replaysStalledWords(inFlight, server) ?? leftWords + inFlightWords(inFlight)
	);
}

/** The round's counts as far as a standing is: its replays (those confirming it at the held-back check), its judgments. */
function countsOf(
	standing: Standing,
): Pick<ExperimentStage, "replays" | "judgments"> {
	const { done, of, track } = standing;
	const count = (each: Standing): StageCount => ({
		done: each.done,
		of: each.of,
	});
	const replays =
		standing.kind === "judging"
			? track.find((each) => each.kind !== "judging")
			: standing;
	const judging = [...track, standing].find((each) => each.kind === "judging");
	return {
		...(replays ? { replays: count(replays) } : {}),
		...(judging
			? { judgments: judging === standing ? { done, of } : count(judging) }
			: {}),
	};
}

/** A version's stage as the page and the CLI both show it: its kind and counts, its words, its stages timed by their records;
 * in a round in waves, the round's counts and the wave under way. */
export function stageOf(
	records: Records,
	standing: Standing,
	version: string,
	isUnderway: boolean,
	originalReplays?: Standing,
	round?: RoundView,
): ExperimentStage {
	const nextTry = Work.nextTry(records);
	const since = isUnderway ? lastMoveOf(standing) : undefined;
	// T149: each stage of the track begun so far, timed by its records; T150: the one under way its time left
	const track = [
		...(originalReplays && standing.kind !== "original-replays"
			? [originalReplays]
			: []),
		...standing.track,
		standing,
	];
	const timed = track.map((each) =>
		stageTimesOf(
			{ ...each, name: stageNameOf(each.kind, version) },
			isUnderway && each === standing,
		),
	);
	const times = timed.map((each) => each.times);
	const tailWords = isUnderway
		? stageTailWordsOf(
				records,
				standing,
				version,
				timed.at(-1) ?? { paceWords: "" },
			)
		: undefined;
	const wave = round && waveUnderwayOf(round);
	// a round's waves all judged or left out: its version judged, whatever its replays not sent
	const isRoundClosed = round?.waves.every(
		({ state }) => state === "judged" || state === "not replayed",
	);
	// a held-back check after the round says itself, never the round's words
	const isRoundWords = wave
		? isUnderway
		: !isUnderway && isRoundClosed && standing.kind !== "held-back-check";
	return {
		kind: standing.kind,
		at: stageAtOf(standing.kind),
		...countsOf(standing),
		// the round's totals while a wave of it is under way; else the counts its standing stands at (a re-ask, a check)
		...(round && wave
			? { replays: round.replays, judgments: round.judgments }
			: {}),
		...(wave ? { wave: { k: wave.k, of: wave.of } } : {}),
		done: standing.done,
		of: standing.of,
		unit: unitOf(standing.kind),
		...(isRoundWords
			? waveWordsOf(wave, standing, version, tailWords)
			: stageWordsOf(standing, version, isUnderway, tailWords)),
		...(since ? { since } : {}),
		// D2-6: replays all reused are timed by none of this experiment's, and still said
		...(times.some((each) => each.startedAt || each.reused) ? { times } : {}),
		...(isUnderway && nextTry && standing.doing === "waiting on the rate limit"
			? { nextTry: new Date(nextTry).toISOString() }
			: {}),
	};
}

/** How it ended, in words: `finish` with what it found of the version it confirmed on, or another experiment started. */
export function endedStage(
	{ decisions }: ExperimentState,
	ended: ExperimentLine["ended"],
): ExperimentStage | undefined {
	if (!ended) return undefined;
	const last = decisions.at(-1);
	return {
		kind: "ended",
		at: stageAtOf("ended"),
		words:
			ended === "stopped"
				? "stopped: another experiment took its place"
				: `finished${last ? ` · ${last.version} ${last.kind}` : ""}`,
	};
}

/**
 * V5-m15: one line judging several versions at once (start re-asking on a changed question): the stage counts every
 * judgment it asked, the original against itself once, under the names of all it judges; none for one version alone.
 */
export function lineJudgingStage(
	records: Records,
	drawn: readonly ComparisonRecord[],
	selfChecks: readonly ComparisonRecord[],
	judged: readonly OverviewVersion[],
): ExperimentStage | undefined {
	const names = judged
		.filter(({ progress }) => progress && progress.doing === "judging")
		.map(({ name }) => name);
	if (names.length < 2) return undefined;
	const judging = judgingIn(
		records,
		[...drawn.filter(({ setup }) => names.includes(setup.b)), ...selfChecks],
		Work.before(records),
	);
	return isLeft(judging)
		? stageOf(records, judging, names.join(", "), true)
		: undefined;
}
