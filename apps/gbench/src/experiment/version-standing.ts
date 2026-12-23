// Where a version stands in its round, from its records: its replays, then its judges, then the same on what confirms it;
// each count with its times and the stages it went through (T149). The overview words and times them.
import type {
	OverviewVersion,
	StageKind,
	VersionProgress,
} from "@graph-bench/contracts";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { Work } from "./line-queue";
import {
	judgmentsCountOf,
	type Round,
	type RoundCount,
	roundOf,
} from "./round";
import type { StageTimed } from "./stage-times";

/** The stages a version goes through on the track. */
export type TrackKind = Exclude<StageKind, "dry-run" | "ended">;

/**
 * How far a version is, in a stage: its replays, then its judges, then the same on what confirms it; with its times, and
 * the stages it went through to get there (T149).
 */
export type Standing = VersionProgress & {
	kind: TrackKind;
	timed: StageTimed;
	track: Standing[];
};

export const isLeft = ({ done, of }: Pick<VersionProgress, "done" | "of">) =>
	done < of;

/** A count of the round, as it stands at a stage. */
export const standingAt = (
	{ done, of, timed }: RoundCount,
	kind: TrackKind,
	doing: VersionProgress["doing"],
): Standing => ({ kind, doing, done, of, timed, track: [] });

/** The judgments of comparisons drawn after `before` (the line's own), or still left: one count. */
export const judgingIn = (
	records: Records,
	comparisons: readonly ComparisonRecord[],
	before: number,
): Standing =>
	standingAt(
		judgmentsCountOf(records, { comparisons, drawnBefore: before }),
		"judging",
		"judging",
	);

/**
 * Where a version stands: how far the line under way is on it, else what its records hold (`isNamed` undefined: no line
 * under way; false: one under way on another, W-16: it stands as when none runs). A fold over its round: its replays, then
 * its judges, then the same on what confirms it.
 */
export function stageStandingOf(
	records: Records,
	experiment: ExperimentRecord,
	{
		name: version,
		original: isOriginal,
	}: Pick<OverviewVersion, "name" | "original">,
	its: readonly ComparisonRecord[],
	isNamed: boolean | undefined,
): Standing {
	const round = roundOf(records, experiment, version, {
		comparisons: its,
		drawnBefore: its.length && isNamed ? Work.before(records) : 0,
		isUnderway: isNamed === true,
	});
	const isWaiting = Work.doing(records)?.activity === "waiting";
	const replaying =
		isWaiting && isNamed ? "waiting on the rate limit" : "replaying";
	// the wave under way in a round in waves, else the whole set worked on
	const [wave] = round.waves as [Round["waves"][number]];
	const worked = standingAt(
		wave.replays,
		isOriginal ? "original-replays" : "version-replays",
		replaying,
	);
	// all in, they stand until its judges are asked
	if (isLeft(worked) || !wave.judgments || !round.confirming) return worked;
	// those it is judged in are drawn together, against the original and the version it was made from: one count
	const judging = {
		...standingAt(wave.judgments, "judging", "judging"),
		track: [worked],
	};
	if (isLeft(judging)) return judging;
	// what confirms it is replayed by `finish` alone: no other line has any of these in
	const confirming = {
		...standingAt(round.confirming, "held-back-check", replaying),
		track: [worked, judging],
	};
	if (confirming.done && isLeft(confirming)) return confirming;
	// what confirms it all in: its held-back check is done (V2-20), never left at judging
	if (confirming.done && !isNamed) return confirming;
	// W-5: all in, the line naming it or not, it stands at its last stage until the next begins
	return judging.of ? judging : worked;
}
