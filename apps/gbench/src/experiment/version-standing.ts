// Where a version stands in its round, from its records: its replays, then its judges, then the same on what confirms it;
// each count with its times and the stages it went through (T149). The overview words and times them.
import type { OverviewVersion, VersionProgress } from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { originalIn } from "./experiment-state";
import { heldReplays } from "./held-replays";
import { RATE_LIMIT_WAITING } from "./rate-limit-room";
import { judgingTimedOf, replaysTimedOf, type StageTimed } from "./stage-times";
import { addedByWave, confirmingOn, wantedOf } from "./waves";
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

/** A version's replays on a set of cases, each with how many are asked: how many are in, and when. */
export function replaysStandingOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	wanted: ReadonlyMap<string, number>,
	at: Standing["at"],
	doing: VersionProgress["doing"] = "replaying",
): Standing {
	// no more a case than are asked: a look at one may have left others
	const held = [
		...Map.groupBy(
			heldReplays(records, experiment).filter(
				(each) => each.version === version && wanted.has(each.caseName),
			),
			({ caseName }) => caseName,
		),
	].flatMap(([name, its]) => its.slice(0, wanted.get(name)));
	return {
		at,
		doing,
		done: held.length,
		of: [...wanted.values()].reduce((sum, replays) => sum + replays, 0),
		timed: replaysTimedOf(records, experiment, held),
		track: [],
	};
}

/** By stage, how much of each wave is in, once a version has several: the original on its cases, its own, its judges.
 * The original's own replays are the first stage; judged two by two, a pair is of the wave its second replay came in. */
export function byWaveOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	original: string | undefined,
	judgedIn: ComparisonRecord | undefined,
): Partial<Record<Standing["at"], { done: number; of: number }[]>> {
	const waves = addedByWave(experiment.setup, version);
	if (waves.length < 2) return {};
	const isOriginal = version === originalIn(records, experiment);
	const placeOf = new Map<string, number>(
		waves.flatMap((added, wave) =>
			added.flatMap(({ case: name, from, to }) =>
				Array.from(
					{ length: to - from },
					(_, at) => [`${name}\n${from + at}`, wave] as const,
				),
			),
		),
	);
	const counted = (places: readonly string[], of: readonly string[]) =>
		waves.map((_, wave) => ({
			done: places.filter((each) => placeOf.get(each) === wave).length,
			of: of.filter((each) => placeOf.get(each) === wave).length,
		}));
	const replaysIn = (side: string) =>
		counted(
			[
				...Map.groupBy(
					heldReplays(records, experiment).filter(
						(each) => each.version === side,
					),
					({ caseName }) => caseName,
				),
			].flatMap(([name, its]) => its.map((_, at) => `${name}\n${at}`)),
			[...placeOf.keys()],
		);
	const judged = () => {
		if (!judgedIn) return waves.map(() => ({ done: 0, of: 0 }));
		const { setup, n } = judgedIn;
		const seen = new Map<string, number>();
		const placeOfPair = new Map<string, string>();
		for (const { id, case: name, a, b } of setup.pairs) {
			const at = seen.get(name) ?? 0;
			seen.set(name, at + 1);
			const place = `${name}\n${isOriginal ? 2 * at + 1 : at}`;
			for (const each of [id, a, b]) placeOfPair.set(each, place);
		}
		const answered = new Set(
			records.comparisons
				.judgements(n)
				.map(({ from, item }) => `${from}\n${item}`),
		);
		const items = Compare.itemsOf(judgedIn).map(({ from, item, on }) => ({
			place: placeOfPair.get(on) ?? "",
			isIn: answered.has(`${from}\n${item}`),
		}));
		return counted(
			items.filter(({ isIn }) => isIn).map(({ place }) => place),
			items.map(({ place }) => place),
		);
	};
	if (isOriginal) return { 1: replaysIn(version), 3: judged() };
	return {
		...(original ? { 1: replaysIn(original) } : {}),
		2: replaysIn(version),
		3: judged(),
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
	const { setup } = experiment;
	const isWaiting = Work.doing(records).includes(RATE_LIMIT_WAITING);
	const replaysIn = (
		wanted: ReadonlyMap<string, number>,
		at: Standing["at"],
	): Standing =>
		replaysStandingOf(
			records,
			experiment,
			version,
			wanted,
			at,
			isWaiting && isNamed ? "waiting on the rate limit" : "replaying",
		);
	const wanted = wantedOf(setup, version);
	if (!wanted.size) return undefined;
	const worked = replaysIn(wanted, isOriginal ? 1 : 2);
	// all in, they stand until its judges are asked
	if (isLeft(worked) || !its.length) return worked;
	// those it is judged in are drawn together, the original against itself too: one count
	const judging = {
		...judgingIn(records, its, isNamed ? Work.before(records) : 0),
		track: [worked],
	};
	if (isLeft(judging) || isOriginal) return judging.of ? judging : worked;
	// what confirms it is replayed by `finish` alone: no other line has any of these in
	const confirming = {
		...replaysIn(confirmingOn(setup, version), 4),
		track: [worked, judging],
	};
	if (confirming.done && isLeft(confirming)) return confirming;
	// what confirms it all in: its confirmation is done (V2-20), never left at judging
	if (confirming.done && !isNamed) return confirming;
	// W-5: all in, the line naming it or not, it stands at its last stage until the next begins
	return judging.of ? judging : worked;
}
