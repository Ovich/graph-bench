// Where a version stands in its round, from its records: its replays, then its judges, then the same on what confirms it;
// each count with its times and the stages it went through (T149). The overview words and times them.
import type { OverviewVersion, VersionProgress } from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { casesAskedOf, replaysAskedOf } from "./experiment-state";
import { heldReplays } from "./held-replays";
import { RATE_LIMIT_WAITING } from "./rate-limit-room";
import { judgingTimedOf, replaysTimedOf, type StageTimed } from "./stage-times";
import { Work } from "./work";

/**
 * How far a version is, in a stage: its replays, then its judges, then the same on what confirms it; with its times, and
 * the stages it went through to get there (T149).
 */
export type Standing = VersionProgress & {
	at: 1 | 2 | 3 | 4;
	timed: StageTimed;
	track: Standing[];
};

export const isLeft = ({ done, of }: Pick<VersionProgress, "done" | "of">) =>
	done < of;

/** The judgments of comparisons drawn after `before` (the line's own), or still left: one count. */
export function judgingIn(
	records: Records,
	comparisons: readonly ComparisonRecord[],
	before: number,
): Standing {
	const counted = comparisons
		.map((comparison) => {
			const files = Compare.stateOf(records, comparison.n)?.files ?? [];
			return {
				done: files.reduce((sum, file) => sum + file.answered, 0),
				of: files.reduce((sum, file) => sum + file.items, 0),
				isNew: comparison.n > before,
				comparison,
			};
		})
		.filter((each) => each.isNew || isLeft(each));
	return {
		at: 3,
		doing: "judging",
		done: counted.reduce((sum, { done }) => sum + done, 0),
		of: counted.reduce((sum, { of }) => sum + of, 0),
		timed: judgingTimedOf(
			records,
			counted.map(({ comparison }) => comparison),
		),
		track: [],
	};
}

/** A version's replays on a set of cases: how many are in of those asked, and when. */
export function replaysStandingOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	set: readonly string[],
	at: Standing["at"],
	{
		isFresh = false,
		doing = "replaying",
	}: { isFresh?: boolean; doing?: VersionProgress["doing"] } = {},
): Standing {
	const names = new Set(set);
	const { setup } = experiment;
	const replays = replaysAskedOf(records, setup, version, setup.replays);
	// no more a case than are asked now: fewer may be, once more are in
	const held = [
		...Map.groupBy(
			heldReplays(records, experiment, isFresh).filter(
				(each) => each.version === version && names.has(each.caseName),
			),
			({ caseName }) => caseName,
		).values(),
	].flatMap((its) => its.slice(0, replays));
	return {
		at,
		doing,
		done: held.length,
		of: names.size * replays,
		timed: replaysTimedOf(records, experiment, held),
		track: [],
	};
}

/**
 * Where a version stands: how far the line under way is on it, else what its records hold (`isNamed` undefined: no line
 * under way; false: one under way on another, W-16: it stands as when none runs). Its replays, then its judges, then the
 * same on what confirms it.
 */
export function standingOf(
	records: Records,
	experiment: ExperimentRecord,
	{
		name: version,
		original: isOriginal,
	}: Pick<OverviewVersion, "name" | "original">,
	its: readonly ComparisonRecord[],
	isNamed: boolean | undefined,
): Standing | undefined {
	const { cases } = experiment.setup;
	const isWaiting = Work.doing(records).includes(RATE_LIMIT_WAITING);
	const replaysIn = (
		set: readonly string[],
		at: Standing["at"],
		isFresh = false,
	): Standing =>
		replaysStandingOf(records, experiment, version, set, at, {
			isFresh,
			doing: isWaiting && isNamed ? "waiting on the rate limit" : "replaying",
		});
	const worked = replaysIn(
		casesAskedOf(experiment.setup, version),
		isOriginal ? 1 : 2,
	);
	// all in, they stand until its judges are asked
	if (isLeft(worked) || !its.length) return worked;
	// those it is judged in are drawn together, the original against itself too: one count
	const judging = {
		...judgingIn(records, its, isNamed ? Work.before(records) : 0),
		track: [worked],
	};
	if (isLeft(judging)) return judging;
	// what confirms it is replayed by `finish` alone: no other line has any of these in
	const confirming = {
		...(cases.test
			? replaysIn(cases.test, 4)
			: replaysIn(cases.tuning, 4, true)),
		track: [worked, judging],
	};
	if (confirming.done && isLeft(confirming)) return confirming;
	// what confirms it all in: its held-back check is done (V2-20), never left at judging
	if (confirming.done && !isNamed) return confirming;
	// W-5: all in, the line naming it or not, it stands at its last stage until the next begins
	return judging.of ? judging : worked;
}
