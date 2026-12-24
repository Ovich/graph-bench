// What the instance reads goes on in an experiment, asked by the places of the page that say it: whether a line is at
// work, and whether a version's replays are with a judge or wait for one.
import type { NowDoing, OverviewExperiment } from "@graph-bench/contracts";

type Now = Pick<OverviewExperiment, "now">;

/** Judge files left by a line that ended: nothing goes on until one is run again. */
const isLeftForJudge = ({ what, line }: NowDoing) =>
	what === "waiting for a judge" && !line;

/** The line at work or its judges; none while only the app is played, nor while what a line left waits. */
export const workIn = ({ now }: Now): NowDoing | undefined =>
	now && now.what !== "playing" && !isLeftForJudge(now) ? now : undefined;

/** Replays judged so far, where the line that asked for them ended and no judge takes the rest. */
export const leftForJudgeIn = ({ now }: Now): NowDoing | undefined =>
	now && isLeftForJudge(now) ? now : undefined;

/** Where a version's judging is, by its name as shown; none while it isn't at its judges. */
export const judgingOf = (
	{ now }: Now,
	version: string,
): "judging" | "waiting for a judge" | undefined =>
	(now?.what === "judging" || now?.what === "waiting for a judge") &&
	now.on?.split(", ").includes(version)
		? now.what
		: undefined;
